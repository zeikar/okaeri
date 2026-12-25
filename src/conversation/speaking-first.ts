/**
 * Speaking first (docs/design.md 4.3): at entry, when a window comes back after
 * a while, when the camera sees the user come back, and after a silence.
 * Server-only.
 *
 * The entry asks the policy; when it says speak, a close still running is
 * given a bounded wait (its summary and threads may change what she says),
 * then aborted, so a local server that takes one request at a time is free
 * for her greeting and the user's first lines; it is retried at the next
 * entry or silence tick. If the visit ends during the wait, there is nobody
 * to greet and the close is left to finish. The cue goes back to the browser,
 * which hands it to the brain. When the chat request for that cue comes, the
 * entry is noted and the thread it was for is put in her context; once her
 * line is in a session (at once, or when the user's next line opens one for
 * her held line), the thread is closed: she has raised it.
 */
import type { DatabaseSync } from "node:sqlite";

import { formatLocalTime } from "../llm/reply-json";
import type { MemoryScope } from "../memory/types";
import type { Conversations, Timers } from "./conversations";
import type { SessionCloser } from "./session-closer";
import {
  decideBack,
  decideEntry,
  decideSilence,
  type EntryDecision,
  type EntryView,
  type PolicyThread,
} from "./speak-policy";
import type { Cues } from "./wording";

export type SpeakingFirstOptions = {
  db: DatabaseSync;
  scope: MemoryScope;
  now: () => number;
  timers: Timers;
  conversations: Conversations;
  closer: SessionCloser;
  /** In the language she speaks. */
  cues: Cues;
  /** Read on every entry, so turning it off applies at once. */
  speakFirst: () => boolean;
  /** How long a running close may hold her greeting. */
  closeWaitMs: number;
};

type Cue = {
  text: string;
  threadId: string | null;
  /** An entry or return greeting, which notes the entry when asked for. */
  greeting: boolean;
};

/** For the evaluation set, which has no page and so no visit. */
const always = () => true;

export class SpeakingFirst {
  private readonly options: SpeakingFirstOptions;
  /** The cue last given and not yet asked for: only one is out at a time. */
  private given: Cue | undefined;
  /** Chat inputs that answered a cue about a thread, until they settle. */
  private readonly raising = new Map<string, string>();
  /** Threads raised in her held lines: closed once a session takes them in. */
  private heldThreads: string[] = [];
  /** Her cued lines since the user's last line (K in 4.3). */
  private unanswered = 0;
  /** When her last cue was asked for: it counts as activity for the silence. */
  private lastCueAt = -Infinity;

  constructor(options: SpeakingFirstOptions) {
    this.options = options;
  }

  /**
   * The entry (the page opened and seen): closes what the last visit left,
   * then decides. Returns the cue for her greeting, or null for none.
   * `stillVisiting` says whether the visit that asked goes on.
   */
  async enter(stillVisiting = always): Promise<string | null> {
    const { conversations } = this.options;
    conversations.entered();
    this.given = undefined;
    this.raising.clear();
    this.heldThreads = [];
    this.unanswered = 0;
    this.lastCueAt = -Infinity;
    return this.greet(null, stillVisiting);
  }

  /**
   * The window came back after RETURN_AFTER_MS hidden: decided like an entry,
   * with this visit's last line counting as contact. The visit goes on: its
   * held lines and the threads raised in them stay.
   */
  async returned(stillVisiting = always): Promise<string | null> {
    const { conversations } = this.options;
    conversations.closeIfIdle();
    return this.greet(conversations.lastLineAt(), stillVisiting);
  }

  /**
   * The camera saw the user come back after AWAY_MS out of its sight: away
   * long enough, a greeting as when a window comes back; else, a word noticing
   * it. The visit goes on.
   */
  async back(stillVisiting = always): Promise<string | null> {
    const { conversations, closer } = this.options;
    conversations.closeIfIdle();
    const lastLineAt = conversations.lastLineAt();
    const decision = decideBack(
      {
        ...this.entryView(lastLineAt),
        unanswered: this.unanswered,
        closing: closer.busy,
      },
      this.options.cues,
    );
    if (decision.kind === "greet") return this.greet(lastLineAt, stillVisiting);
    if (decision.kind === "quiet") return null;
    this.given = { text: decision.cue, threadId: null, greeting: false };
    return decision.cue;
  }

  /**
   * The browser saw the app open, visible and silent for SILENCE_MS. Returns
   * the cue for one remark, or null. A quiet tick is when closes stopped at
   * entry, or failed, are retried: the model is free.
   */
  silence(): string | null {
    const { conversations, closer, cues, now, speakFirst } = this.options;
    conversations.closeIfIdle();
    const view = {
      now: now(),
      speakFirst: speakFirst(),
      lastActivityAt: Math.max(
        conversations.lastLineAt() ?? -Infinity,
        conversations.visitStart,
        this.lastCueAt,
      ),
      unanswered: this.unanswered,
      closing: closer.busy,
    };
    const decision = decideSilence(view, cues);
    if (decision.kind === "quiet") {
      void closer.retryPending();
      return null;
    }
    this.given = { text: decision.cue, threadId: null, greeting: false };
    return decision.cue;
  }

  private async greet(
    lastLineAt: number | null,
    stillVisiting: () => boolean,
  ): Promise<string | null> {
    const { closer } = this.options;
    // Closes that failed before, or never ran because the server stopped.
    void closer.retryPending();
    if (this.decide(lastLineAt).kind === "quiet") return null;
    if (closer.busy) await this.waitForCloses(stillVisiting);
    if (!stillVisiting()) return null;
    // Decided again: a close that finished may have opened or resolved threads.
    const decision = this.decide(lastLineAt);
    if (decision.kind === "quiet") return null;
    this.given = {
      text: decision.cue,
      threadId: decision.threadId,
      greeting: true,
    };
    return decision.cue;
  }

  /**
   * Called by the chat route for a direction input. If it carries the cue
   * given at entry, notes the entry (a live page asked for her greeting) and
   * returns the thread to bring up, if any, remembering it for when the
   * line settles.
   */
  cueAsked(inputId: string, content: string): string | null {
    // A tool round asks again with the same input.
    const raising = this.raising.get(inputId);
    if (raising !== undefined) return raising;
    const given = this.given;
    if (!given || !content.endsWith(given.text)) return null;
    this.given = undefined;
    this.unanswered += 1;
    this.lastCueAt = this.options.now();
    if (given.greeting) this.markEntry();
    if (given.threadId === null) return null;
    this.raising.set(inputId, given.threadId);
    return given.threadId;
  }

  /** Her context didn't carry the thread after all: nothing to close. */
  notRaised(inputId: string): void {
    this.raising.delete(inputId);
  }

  /**
   * A turn settled, its line kept in a session, held, or not at all. A
   * thread raised in a line kept in a session closes now; in a held line,
   * once a user line opens a session for it; otherwise it stays open.
   */
  settled(inputId: string, kept: "session" | "held" | null): void {
    const threadId = this.raising.get(inputId);
    if (threadId === undefined) return;
    this.raising.delete(inputId);
    if (kept === "session") this.closeThreads([threadId]);
    else if (kept === "held") this.heldThreads.push(threadId);
  }

  /**
   * A user line was written: her lines are answered, and the held ones it
   * took into a session count now.
   */
  userSpoke(): void {
    this.unanswered = 0;
    if (this.heldThreads.length === 0) return;
    const threads = this.heldThreads;
    this.heldThreads = [];
    this.closeThreads(threads);
  }

  private closeThreads(ids: string[]): void {
    const { db, scope, now } = this.options;
    const close = db.prepare(
      `UPDATE threads SET closed_at = ?
       WHERE id = ? AND user_id = ? AND character_id = ? AND closed_at IS NULL`,
    );
    for (const id of ids) {
      close.run(now(), id, scope.userId, scope.characterId);
    }
  }

  private decide(lastLineAt: number | null): EntryDecision {
    return decideEntry(this.entryView(lastLineAt), this.options.cues);
  }

  private entryView(lastLineAt: number | null): EntryView {
    const { db, scope, now, speakFirst } = this.options;
    const at = now();
    const relationship = db
      .prepare(
        `SELECT last_seen_at, last_entry_at FROM relationship
         WHERE user_id = ? AND character_id = ?`,
      )
      .get(scope.userId, scope.characterId) as
      | { last_seen_at: number | null; last_entry_at: number | null }
      | undefined;
    // A thread counts from when it was said: its session's end, not when a
    // late close wrote it.
    const rows = db
      .prepare(
        `SELECT t.id, t.event_date AS eventDate,
                COALESCE(s.ended_at, t.created_at) AS openedAt
         FROM threads t LEFT JOIN sessions s ON s.id = t.source_session_id
         WHERE t.user_id = ? AND t.character_id = ? AND t.closed_at IS NULL
           AND t.expires_at > ?`,
      )
      .all(scope.userId, scope.characterId, at) as {
      id: string;
      eventDate: string | null;
      openedAt: number;
    }[];
    // One raised in a greeting nobody has answered yet is still open, and
    // isn't asked about twice.
    const threads: PolicyThread[] = rows.filter(
      (row) => !this.heldThreads.includes(row.id),
    );
    return {
      now: at,
      today: localDay(at),
      speakFirst: speakFirst(),
      lastSeenAt: relationship?.last_seen_at ?? null,
      lastEntryAt: relationship?.last_entry_at ?? null,
      lastLineAt,
      threads,
    };
  }

  /**
   * Waits for running closes up to the bound, then stops them for later. If
   * the visit ended meanwhile they run on: nobody is waiting for the model.
   */
  private async waitForCloses(stillVisiting: () => boolean): Promise<void> {
    const { closer, timers, closeWaitMs } = this.options;
    let handle: unknown;
    const timeUp = new Promise<void>((resolve) => {
      handle = timers.setTimeout(resolve, closeWaitMs);
    });
    await Promise.race([closer.idle(), timeUp]);
    timers.clearTimeout(handle);
    if (closer.busy && stillVisiting()) await closer.abortAll();
  }

  /** So a greeting nobody answers isn't repeated with the same elapsed time. */
  private markEntry(): void {
    const { db, scope, now } = this.options;
    db.prepare(
      `INSERT INTO relationship (user_id, character_id, last_entry_at, session_count)
       VALUES (?, ?, ?, 0)
       ON CONFLICT (user_id, character_id) DO UPDATE SET
         last_entry_at = excluded.last_entry_at`,
    ).run(scope.userId, scope.characterId, now());
  }
}

function localDay(at: number): string {
  return formatLocalTime(at).slice(0, 10);
}
