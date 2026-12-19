import { NextRequest, NextResponse } from "next/server";
import { refuseCaller } from "../caller-check";
import { parseChatRequest } from "../chat-request";
import { TOOL_CALLS_PER_ROUND } from "../chat-limits";
import { readLLMConfig } from "../llm-config";
import { boundReply } from "../reply-budget";
import { getApp } from "../../../server/app";
import { errorKind } from "../../../server/error-kind";
import { tabIdOf } from "../../../server/lease";
import { createProvider } from "../../../server/llm";
import { turnPrompt } from "../../../server/turn-prompt";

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
  const { messages, tools, input } = parsed.value;
  // Without it the server can't tell her lines' turns apart (docs/design.md 3).
  if (!input) {
    return NextResponse.json({ error: "input is required" }, { status: 400 });
  }
  // In the address, since Charivo's remote client sends no headers of ours.
  const tab = tabIdOf(request.nextUrl.searchParams.get("tab"));
  if (tab === null) {
    return NextResponse.json({ error: "tab is required" }, { status: 400 });
  }
  // A user line is the last message: okaeri registers no tools, so no
  // tool-call or tool turn follows it.
  const userLine = input.type === "user" ? messages.at(-1) : undefined;
  if (input.type === "user" && userLine?.role !== "user") {
    return NextResponse.json(
      { error: "A user input must end with a user message" },
      { status: 400 },
    );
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

  let app;
  let conversations;
  try {
    app = getApp();
    // Only the tab holding the lease talks to her (docs/design.md 3).
    if (!app.lease.keep(tab)) {
      return NextResponse.json(
        { error: "Open in another tab", elsewhere: true },
        { status: 409 },
      );
    }
    conversations = app.conversations;
    // Written before the model is asked, so a line is kept even when her
    // reply fails or is cut (4.1).
    if (userLine) conversations.userLine(input.id, userLine.content);
  } catch (error) {
    console.error(`Failed to write the line: ${errorKind(error)}`);
    return NextResponse.json(
      { error: "Failed to generate response" },
      { status: 500 },
    );
  }

  if (userLine) {
    try {
      app.speaking.userSpoke();
    } catch (error) {
      // Only a raised thread stays open; the line itself is kept.
      console.error(`Failed to close a raised thread: ${errorKind(error)}`);
    }
  }

  const prompt = await turnPrompt(
    app,
    messages,
    input,
    llm.config.contextTokens,
  );

  try {
    const llmProvider = createProvider(llm.config);

    // The request's signal aborts when the browser does (a line the user cut
    // off), so the model stops working on a reply nobody will hear.
    const result = await llmProvider.generateResponseWithTools(prompt, tools, {
      signal: request.signal,
    });

    const message = boundReply(result.content);
    // Taken over while the model worked: the reply belongs to no visit now.
    if (!app.lease.keep(tab)) {
      return NextResponse.json(
        { error: "Open in another tab", elsewhere: true },
        { status: 409 },
      );
    }
    try {
      conversations.replyProduced(input, message);
    } catch (error) {
      // She still answers; only this line goes unwritten.
      console.error(`Failed to keep the reply: ${errorKind(error)}`);
    }

    return NextResponse.json({
      success: true,
      message,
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
    const kind = errorKind(error);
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
