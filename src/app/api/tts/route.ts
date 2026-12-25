import { SAMPLE_RATE } from "../../../server/voice-text";
import { speakLine, voiceReady } from "../../../server/voice";
import { refuseCaller } from "../caller-check";
import { CHAT_REPLY_MAX_CHARS } from "../chat-limits";

export async function POST(request: Request) {
  const refusal = refuseCaller(request);
  if (refusal) return refusal;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  // The voice is the character's: the remote player always sends one, an
  // OpenAI name.
  const { text: rawText } = (body ?? {}) as { text?: unknown };
  const text = typeof rawText === "string" ? rawText.trim() : "";
  if (text === "" || text.length > CHAT_REPLY_MAX_CHARS) {
    return Response.json(
      { error: `text must be 1 to ${CHAT_REPLY_MAX_CHARS} characters` },
      { status: 400 },
    );
  }

  if (!voiceReady()) {
    return Response.json(
      { error: "Her voice is still being downloaded" },
      { status: 503 },
    );
  }
  // Stopping her line cancels the stream, and the synthesis with it. A failure
  // breaks the stream, which the player reports.
  return new Response(speakLine(text), {
    headers: {
      "Content-Type": `audio/pcm; rate=${SAMPLE_RATE}; channels=1`,
      "Cache-Control": "no-store",
    },
  });
}
