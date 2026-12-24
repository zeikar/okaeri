/**
 * Whether she speaks first, and about what (docs/design.md 4.3). Pure: the
 * caller reads the state, passes it in, and acts on the decision. Rules
 * decide; the LLM is called only once they say speak.
 */
import {
  BACK_CUE,
  FIRST_MEETING_CUE,
  LONG_AWAY,
  RETURN_CUE,
  RETURN_WITH_THREAD_CUE,
  SILENCE_CUE,
  VERY_LONG_AWAY,
} from "./cues";

export type PolicyThread = {
  id: string;
  /** `YYYY-MM-DD`, the user's local day, or null. */
  eventDate: string | null;
  /** When the user mentioned it: its session's end. */
  openedAt: number;
};

export type EntryView = {
  now: number;
  /** The user's local day now, `YYYY-MM-DD`. */
  today: string;
  speakFirst: boolean;
  /** When the last conversation ended; null before the first one. */
  lastSeenAt: number | null;
  /** When she last greeted at entry; null if she never has. */
  lastEntryAt: number | null;
  /**
   * The last line this visit (a window come back to): it counts as contact too.
   * Null at entry, which closes what came before.
   */
  lastLineAt: number | null;
  /** Open, unexpired threads. */
  threads: PolicyThread[];
};

export type EntryDecision =
  | { kind: "quiet"; reason: "off" | "just-here" }
  | { kind: "greet"; cue: string; threadId: string | null };

/**
 * Back this soon after the last conversation or greeting, she has already
 * said what there was to say: a reload, a window closed by mistake.
 */
export const JUST_HERE_MS = 10 * 60_000;

/** Away this long is "a while", and VERY_LONG_AWAY_MS "a long while". */
export const LONG_AWAY_MS = 7 * 24 * 60 * 60_000;
export const VERY_LONG_AWAY_MS = 3 * LONG_AWAY_MS;

export function decideEntry(view: EntryView): EntryDecision {
  if (!view.speakFirst) return { kind: "quiet", reason: "off" };
  if (
    view.lastSeenAt === null &&
    view.lastEntryAt === null &&
    view.lastLineAt === null
  ) {
    return { kind: "greet", cue: FIRST_MEETING_CUE, threadId: null };
  }
  // A greeting nobody answered counts too, so it isn't repeated with the
  // same elapsed time.
  const lastContact = Math.max(
    view.lastSeenAt ?? -Infinity,
    view.lastEntryAt ?? -Infinity,
    view.lastLineAt ?? -Infinity,
  );
  const away = view.now - lastContact;
  if (away < JUST_HERE_MS) return { kind: "quiet", reason: "just-here" };
  const absence =
    away >= VERY_LONG_AWAY_MS
      ? VERY_LONG_AWAY
      : away >= LONG_AWAY_MS
        ? LONG_AWAY
        : "";
  const thread = pickThread(view.threads, view.today, view.now);
  return thread
    ? {
        kind: "greet",
        cue: absence + RETURN_WITH_THREAD_CUE,
        threadId: thread.id,
      }
    : { kind: "greet", cue: absence + RETURN_CUE, threadId: null };
}

/** A thread opened less than this ago was just talked about. */
export const FRESH_THREAD_MS = 3 * 60 * 60_000;

/**
 * The thread worth asking about at entry: one whose day has passed (the
 * latest such day first: "how did it go?"), else the newest without a day.
 * Not one just talked about (less than three hours ago), and not one whose
 * day is today or still ahead: raising it closes it, and it may not have
 * happened yet. Her context still lists it, so she can wish them luck.
 */
export function pickThread(
  threads: PolicyThread[],
  today: string,
  now: number,
): PolicyThread | undefined {
  const settled = threads.filter((t) => now - t.openedAt >= FRESH_THREAD_MS);
  const due = settled
    .filter((t) => t.eventDate !== null && t.eventDate < today)
    .sort(
      (a, b) =>
        b.eventDate!.localeCompare(a.eventDate!) || b.openedAt - a.openedAt,
    );
  if (due[0]) return due[0];
  return settled
    .filter((t) => t.eventDate === null)
    .sort((a, b) => b.openedAt - a.openedAt)[0];
}

/** A window hidden at least this long greets like an entry when it comes back (G). */
export const RETURN_AFTER_MS = 30 * 60_000;
/** Open, visible and silent this long, she may say something (M, under N). */
export const SILENCE_MS = 10 * 60_000;
/** Her lines nobody answered in a row, after which she stays quiet (K). */
export const MAX_UNANSWERED = 2;

export type SilenceView = {
  now: number;
  speakFirst: boolean;
  /** The last line either of them said this visit, or the visit's start. */
  lastActivityAt: number;
  /** Her lines since the user's last one: greetings and remarks. */
  unanswered: number;
  /** A close is running: on a local server her remark would wait behind it. */
  closing: boolean;
};

export type SilenceDecision =
  | { kind: "quiet"; reason: "off" | "too-soon" | "unanswered" | "closing" }
  | { kind: "remark"; cue: string };

export function decideSilence(view: SilenceView): SilenceDecision {
  if (!view.speakFirst) return { kind: "quiet", reason: "off" };
  if (view.now - view.lastActivityAt < SILENCE_MS) {
    return { kind: "quiet", reason: "too-soon" };
  }
  if (view.unanswered >= MAX_UNANSWERED) {
    return { kind: "quiet", reason: "unanswered" };
  }
  if (view.closing) return { kind: "quiet", reason: "closing" };
  return { kind: "remark", cue: SILENCE_CUE };
}

/**
 * Out of the camera's sight this long, the user has stepped away: when they
 * are seen again, the browser says they are back. The browser counts it.
 */
export const AWAY_MS = 3 * 60_000;

export type BackView = EntryView & {
  /** Her lines since the user's last one: greetings and remarks. */
  unanswered: number;
  /** A close is running: on a local server her line would wait behind it. */
  closing: boolean;
};

export type BackDecision =
  | EntryDecision
  | { kind: "quiet"; reason: "unanswered" | "closing" }
  | { kind: "notice"; cue: string };

/**
 * The camera saw the user come back after AWAY_MS. Away long enough to be
 * welcomed back (an entry would greet), she greets as at an entry; back
 * soon after their last words, she just notices it, unless her last lines
 * went unanswered or a close is running.
 */
export function decideBack(view: BackView): BackDecision {
  const entry = decideEntry(view);
  if (entry.kind === "greet" || entry.reason === "off") return entry;
  if (view.unanswered >= MAX_UNANSWERED) {
    return { kind: "quiet", reason: "unanswered" };
  }
  if (view.closing) return { kind: "quiet", reason: "closing" };
  return { kind: "notice", cue: BACK_CUE };
}
