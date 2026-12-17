import { NextRequest, NextResponse } from "next/server";
import type { LLMUsage } from "@charivo/core";
import { createOpenAILLMProvider } from "@charivo/server/openai";
import { refuseCaller } from "../caller-check";
import { parseChatRequest } from "../chat-request";
import { CHAT_OPENAI_MODEL, TOOL_CALLS_PER_ROUND } from "../chat-limits";
import { boundReply } from "../reply-budget";

// A local OpenAI-compatible model needs `baseURL` in Charivo's provider first
// (docs/plan.md 4.6); until then the route speaks to OpenAI only.
function createProvider(apiKey: string) {
  // The SDK reads OPENAI_LOG when its client is built, and at `debug` it
  // prints provider error bodies itself; the provider config has no log option.
  process.env.OPENAI_LOG = "off";
  return createOpenAILLMProvider({
    apiKey,
    model: CHAT_OPENAI_MODEL,
    // The model rejects `temperature` unless reasoning is off.
    reasoningEffort: "none",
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
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("OPENAI_API_KEY is not set (see .env.example)");
    return NextResponse.json(
      { error: "Failed to generate response" },
      { status: 500 },
    );
  }

  try {
    const llmProvider = createProvider(apiKey);

    const { messages, tools } = parsed.value;
    const result = await llmProvider.generateResponseWithTools(messages, tools);

    return NextResponse.json({
      success: true,
      message: boundReply(result.content),
      // The request budgets assume at most TOOL_CALLS_PER_ROUND calls per
      // round; more would push the next request past the message cap, so
      // the extra calls are dropped.
      toolCalls: result.toolCalls?.slice(0, TOOL_CALLS_PER_ROUND),
    });
  } catch (error) {
    // The error, its message and its cause carry the provider's text, which
    // can echo a key, so only a fixed message and the numeric status are logged.
    const status = upstreamStatus(error);
    console.error(
      status === undefined
        ? "LLM provider error"
        : `LLM provider error (upstream status ${status})`,
    );

    return NextResponse.json(
      { error: "Failed to generate response" },
      { status: 500 },
    );
  }
}
