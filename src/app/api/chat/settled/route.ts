import { getApp } from "../../../../server/app";
import { errorKind } from "../../../../server/error-kind";
import { tabIdOf } from "../../../../server/visit";
import { refuseCaller } from "../../caller-check";

const MAX_INPUT_ID_CHARS = 128;

/**
 * The browser reports how a turn settled: `heard` when her line played (in
 * full, or cut after playback began) or its speech failed after her caption
 * showed it (docs/design.md 4.1). The reply text is the one /api/chat kept.
 * An unheard one also stops the model, if it is still working on that line.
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
  const fields = (body ?? {}) as Record<string, unknown>;
  const { inputId, heard } = fields;
  const tab = tabIdOf(fields.tab);
  if (
    typeof inputId !== "string" ||
    inputId.length === 0 ||
    inputId.length > MAX_INPUT_ID_CHARS ||
    typeof heard !== "boolean" ||
    tab === null
  ) {
    return Response.json(
      { error: "Expected { inputId: string, heard: boolean, tab: string }" },
      { status: 400 },
    );
  }

  try {
    const { visit, chats, conversations, speaking } = getApp();
    // A page whose visit is over writes nothing into the session of the one
    // that came after.
    if (visit !== tab) {
      return Response.json(
        { error: "This page is not the visit" },
        { status: 409 },
      );
    }
    if (!heard) chats.get(inputId)?.abort();
    speaking.settled(inputId, conversations.settled(inputId, heard));
  } catch (error) {
    console.error(`Failed to write her line: ${errorKind(error)}`);
    return Response.json({ error: "Failed to write" }, { status: 500 });
  }
  return Response.json({ success: true });
}
