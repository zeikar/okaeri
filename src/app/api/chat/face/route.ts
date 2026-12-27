import { getApp } from "../../../../server/app";
import { errorKind } from "../../../../server/error-kind";
import { createProvider } from "../../../../server/llm";
import { FACE_CALL, tabIdOf } from "../../../../server/visit";
import { refuseCaller } from "../../caller-check";
import { parseChatRequest } from "../../chat-request";
import { readLLMConfig } from "../../llm-config";

/**
 * Later than this her line is mostly said, and a local server that answers
 * one request at a time is wanted for the next one.
 */
const FACE_TIMEOUT_MS = 5_000;

/**
 * Picks the face for a line she is saying: `@charivo/avatar` on the page
 * writes the prompt and reads the answer. Nothing of it is kept.
 */
export async function POST(request: Request) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = parseChatRequest(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }
  const tab = tabIdOf(new URL(request.url).searchParams.get("tab"));
  if (tab === null) {
    return Response.json({ error: "tab is required" }, { status: 400 });
  }

  const call = new AbortController();
  let chats: Map<string, AbortController> | undefined;
  try {
    const app = getApp();
    if (app.visit !== tab) {
      return Response.json(
        { error: "This page is not the visit" },
        { status: 409 },
      );
    }
    const llm = readLLMConfig();
    if (!llm.ok) throw new Error(llm.error);

    chats = app.chats;
    // The line before is over.
    chats.get(FACE_CALL)?.abort();
    chats.set(FACE_CALL, call);
    const message = await createProvider(llm.config).generateResponse(
      parsed.value.messages,
      {
        signal: AbortSignal.any([
          call.signal,
          request.signal,
          AbortSignal.timeout(FACE_TIMEOUT_MS),
        ]),
      },
    );
    return Response.json({ success: true, message });
  } catch (error) {
    if (!call.signal.aborted) {
      console.error(`Failed to pick her face: ${errorKind(error)}`);
    }
    return Response.json({ error: "Failed to pick a face" }, { status: 500 });
  } finally {
    if (chats?.get(FACE_CALL) === call) chats.delete(FACE_CALL);
  }
}
