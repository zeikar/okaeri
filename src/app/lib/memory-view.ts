/**
 * What the memory screen shows (docs/design.md 4.5), as `/api/memory` sends
 * it; shared by the route and the browser.
 */

/** The most a memory item added by hand may hold. */
export const MAX_ITEM_CHARS = 500;

export type SessionStatus =
  /** The session this visit is in. */
  | "open"
  /** Waiting for its memory step, or in it. */
  | "closing"
  /** Its memory step failed too often; only a retry runs it again. */
  | "stuck"
  | "done";

export type MemoryView = {
  speakFirst: {
    on: boolean;
    /** `OKAERI_SPEAK_FIRST=off` keeps her from it whatever the screen says. */
    lockedOff: boolean;
  };
  items: { id: string; text: string; createdAt: number }[];
  threads: { id: string; text: string; date: string | null }[];
  requests: { id: string; text: string }[];
  /** Newest first. */
  sessions: {
    id: string;
    startedAt: number;
    status: SessionStatus;
    /** Kept lines; 0 once the conversation is deleted. */
    lines: number;
    summary: string | null;
  }[];
};
