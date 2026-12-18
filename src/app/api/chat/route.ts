import { NextRequest, NextResponse } from "next/server";
import type { LLMUsage } from "@charivo/core";
import { createOpenAILLMProvider } from "@charivo/server/openai";
import { refuseCaller } from "../caller-check";
import { parseChatRequest } from "../chat-request";
import { TOOL_CALLS_PER_ROUND } from "../chat-limits";
import { readLLMConfig, type LLMConfig } from "../llm-config";
import { boundReply } from "../reply-budget";

function createProvider({ apiKey, baseURL, model, timeoutMs }: LLMConfig) {
  // The SDK reads OPENAI_LOG when its client is built, and at `debug` it
  // prints provider error bodies itself; the provider config has no log option.
  process.env.OPENAI_LOG = "off";
  return createOpenAILLMProvider({
    apiKey,
    baseURL,
    model,
    timeoutMs,
    // OpenAI's gpt-5 models reject `temperature` unless reasoning is off; a
    // local server may not know the parameter, so it gets none.
    ...(baseURL ? {} : { reasoningEffort: "none" as const }),
    onUsage: logUsage,
  });
}

// Since this module was loaded, so a dev-server reload of it starts over.
let totalTokens = 0;

function logUsage(usage: LLMUsage): void {
  const { model, inputTokens, outputTokens, cachedInputTokens } = usage;
  const tokens = inputTokens + outputTokens;
  totalTokens += tokens;
  const cached =
    cachedInputTokens === undefined ? "" : ` (${cachedInputTokens} cached)`;
  console.log(
    `LLM usage: ${model} ${inputTokens} in${cached} + ${outputTokens} out = ${tokens} tokens (${totalTokens} in total)`,
  );
}

/** The upstream HTTP status, if the error's cause carries one. */
function upstreamStatus(error: unknown): number | undefined {
  const cause = (error as { cause?: unknown } | null)?.cause;
  const status = (cause as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

export async function POST(request: NextRequest) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = parseChatRequest(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  // Named in the log, since on a first run it is the likely cause.
  const llm = readLLMConfig();
  if (!llm.ok) {
    console.error(llm.error);
    return NextResponse.json(
      { error: "Failed to generate response" },
      { status: 500 },
    );
  }

  try {
    const llmProvider = createProvider(llm.config);

    const { messages, tools } = parsed.value;
    // The request's signal aborts when the browser does (a line the user cut
    // off), so the model stops working on a reply nobody will hear.
    const result = await llmProvider.generateResponseWithTools(
      messages,
      tools,
      { signal: request.signal },
    );

    return NextResponse.json({
      success: true,
      message: boundReply(result.content),
      // The request budgets assume at most TOOL_CALLS_PER_ROUND calls per
      // round; more would push the next request past the message cap, so
      // the extra calls are dropped.
      toolCalls: result.toolCalls?.slice(0, TOOL_CALLS_PER_ROUND),
    });
  } catch (error) {
    if (request.signal.aborted) {
      return NextResponse.json({ error: "Request aborted" }, { status: 499 });
    }
    // The error, its message and its cause carry the provider's text, which
    // can echo a key, so only its class name, a system error code from its
    // causes and the numeric status are logged: enough to tell a timeout
    // (CharivoTimeoutError) from a local server that isn't running
    // (ECONNREFUSED, three causes down through the SDK).
    const status = upstreamStatus(error);
    const kind = [errorName(error), systemErrorCode(error)]
      .filter(Boolean)
      .join(" ");
    console.error(
      `LLM provider error${kind ? ` ${kind}` : ""}${
        status === undefined ? "" : ` (upstream status ${status})`
      }`,
    );

    return NextResponse.json(
      { error: "Failed to generate response" },
      { status: 500 },
    );
  }
}

/** An error's class name, when it is one: never free text. */
function errorName(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  return /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : undefined;
}

/** The first errno-style code (ECONNREFUSED) in an error's causes. */
function systemErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 6 && current instanceof Error; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^E[A-Z]{2,30}$/.test(code)) return code;
    current = current.cause;
  }
  return undefined;
}
