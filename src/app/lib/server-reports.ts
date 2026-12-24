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

/**
 * Reports a settled turn; a lost report loses her line, and leaves the model
 * to finish one that was cut. Rejects with `NotTheVisitError` like the rest: Charivo's client turns a refused chat
 * into a provider error without its status, so this is where the page learns
 * its visit is over.
 */
export async function reportSettled(
  tab: string,
  inputId: string,
  result: BrainTurnResult,
): Promise<void> {
  const heard = heardLine(result);
  if (heard === undefined) return;
  await post("/api/chat/settled", { tab, inputId, heard });
}

/** Makes this page the visit (docs/design.md 3), in place of any other. */
export async function claimVisit(tab: string): Promise<void> {
  await post("/api/visit", { tab, event: "claim" });
}

/**
 * A moment she might speak first (docs/design.md 4.3): the entry, which also
 * closes a session an earlier page left open; the window visible again after
 * a while; the user seen by the camera again after stepping away; a silence.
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

/** Ends this visit. Sent from `pagehide`, so it outlives the page. */
export async function reportLeaving(tab: string): Promise<void> {
  await post("/api/visit", { tab, event: "leave" });
}

/** A 409 (docs/design.md 3): this page's visit is over, or never began. */
export class NotTheVisitError extends Error {
  constructor() {
    super("This page is not the visit");
    this.name = "NotTheVisitError";
  }
}

async function post(path: string, body: unknown): Promise<Response> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  });
  if (response.status === 409) throw new NotTheVisitError();
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response;
}
