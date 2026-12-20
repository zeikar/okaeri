// What the browser tells the server about the conversation (docs/design.md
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
export function reportSettled(
  tab: string,
  inputId: string,
  result: BrainTurnResult,
): void {
  const heard = heardLine(result);
  if (heard === undefined) return;
  void post("/api/chat/settled", { tab, inputId, heard }).catch(
    (error: unknown) => {
      console.error("Failed to report her line:", error);
    },
  );
}

/**
 * Takes the lease for this tab (docs/design.md 3), from another tab with
 * `takeOver`, or renews it. Returns whether this tab holds it.
 */
export async function claimLease(
  tab: string,
  event: "claim" | "renew",
  takeOver = false,
): Promise<boolean> {
  const response = await post("/api/visit", { tab, event, takeOver });
  const { held } = (await response.json()) as { held?: unknown };
  return held === true;
}

/**
 * A moment she might speak first (docs/design.md 4.3): the entry, which also
 * closes a session an earlier tab left open; the tab visible again after a
 * while; the user seen by the camera again after stepping away; a silence.
 * Returns her cue, or null when she stays quiet.
 */
export async function reportMoment(
  tab: string,
  event: "enter" | "return" | "back" | "silence",
): Promise<string | null> {
  const response = await post("/api/visit", { tab, event });
  const { cue } = (await response.json()) as { cue?: unknown };
  return typeof cue === "string" && cue !== "" ? cue : null;
}

/** Closes this visit's session. Sent from `pagehide`, so it outlives the page. */
export async function reportLeaving(tab: string): Promise<void> {
  await post("/api/visit", { tab, event: "leave" });
}

/** The server serves another tab now (docs/design.md 3): this one lost the lease. */
export class OpenElsewhereError extends Error {
  constructor() {
    super("She is open in another tab");
    this.name = "OpenElsewhereError";
  }
}

async function post(path: string, body: unknown): Promise<Response> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (response.status === 409) throw new OpenElsewhereError();
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response;
}
