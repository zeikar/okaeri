// What the browser tells the server about the conversation (docs/plan.md
// 4.1): how each turn settled, and when a visit starts and ends. The server
// keeps the transcript; the browser only reports what it saw.
import type { BrainTurnResult } from "@charivo/core";

/**
 * Whether her line counts as heard, or undefined when the input sent no
 * request. A line cut after playback began counts in full, since Charivo
 * can't say how much of a plain line was heard; a line whose speech failed
 * counts too, since her caption showed it and Charivo keeps it in history.
 */
export function heardLine(result: BrainTurnResult): boolean | undefined {
  switch (result.status) {
    case "silent":
      return undefined;
    case "completed":
      return true;
    case "cancelled":
      // No text: retired before her reply reached the stage. No heardText
      // with text: cut after playback began, amount unknown.
      return result.text !== "" && result.heardText !== "";
    case "failed":
      return result.stage === "tts";
  }
}

/** Reports a settled turn; a lost report only loses her line. */
export function reportSettled(inputId: string, result: BrainTurnResult): void {
  const heard = heardLine(result);
  if (heard === undefined) return;
  void post("/api/chat/settled", { inputId, heard }).catch((error: unknown) => {
    console.error("Failed to report her line:", error);
  });
}

/**
 * A moment she might speak first (docs/plan.md 4.3): the entry, which also
 * closes a session an earlier tab left open; the tab visible again after a
 * while; a silence. Returns her cue, or null when she stays quiet.
 */
export async function reportMoment(
  event: "enter" | "return" | "silence",
): Promise<string | null> {
  const response = await post("/api/visit", { event });
  const { cue } = (await response.json()) as { cue?: unknown };
  return typeof cue === "string" && cue !== "" ? cue : null;
}

/** Closes this visit's session. Sent from `pagehide`, so it outlives the page. */
export async function reportLeaving(): Promise<void> {
  await post("/api/visit", { event: "leave" });
}

async function post(path: string, body: unknown): Promise<Response> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response;
}
