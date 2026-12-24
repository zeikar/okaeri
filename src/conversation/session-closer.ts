/**
 * Step 2 of a session's close (docs/design.md 4.1): memory, then the summary
 * and threads, retried until done. Server-only.
 *
 * Not one transaction: each ingested chunk stays committed, and a retry picks
 * up from the chunks not yet in the ledger. The summary, the threads and the
 * step's completion are written together, after every chunk is ingested.
 * After `MAX_FAILURES` failures, counted in SQLite, the session is stuck: it
 * is retried only by hand, from the memory screen. A model that can't be used
 * at all (no server, a wrong config, a refused key) is not the session's
 * failure and is not counted.
 *
 * One session at a time, the earliest ended first, across all sessions: a
 * session's summary reads the threads the ones before it opened, and one
 * local model serves one request at a time anyway.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { transaction } from "../db/sqlite";
import type { Memory, MemoryScope, Turn } from "../memory/types";
import { errorKind, modelProblem } from "../server/error-kind";
import {
  summarizeSession,
  type OpenThread,
  type StandingRequest,
  type SummarizerLLM,
} from "./summarizer";

export const MAX_FAILURES = 3;
const DAY_MS = 24 * 60 * 60_000;
/** A thread with a date expires this long after its day. */
export const THREAD_GRACE_MS = 3 * DAY_MS;
/** A thread without one expires this long after it was opened. */
export const THREAD_LIFETIME_MS = 14 * DAY_MS;
/** The open threads the summary call is shown, newest first, within its budget. */
const MAX_SHOWN_THREADS = 20;
/** The standing requests kept active at once, newest first. */
export const MAX_ACTIVE_REQUESTS = 12;
const MIN_REQUEST_CHARS = 3;

export type SessionCloserOptions = {
  db: DatabaseSync;
  scope: MemoryScope;
  memory: Memory;
  llm: SummarizerLLM;
  now: () => number;
  /** The most lines, in estimated tokens, one summary call reads. */
  partTokens: number;
  /** The most open threads, in estimated tokens, the summary call is shown. */
  threadTokens: number;
  newId?: () => string;
};

type SessionRow = {
  id: string;
  started_at: number;
  ended_at: number | null;
  memory_done_at: number | null;
  memory_failures: number;
};

export class SessionCloser {
  private readonly db: DatabaseSync;
  private readonly scope: MemoryScope;
  private readonly memory: Memory;
  private readonly llm: SummarizerLLM;
  private readonly now: () => number;
  private readonly partTokens: number;
  private readonly threadTokens: number;
  private readonly newId: () => string;
  /** Sessions asked for and not yet started, with what ends their wait. */
  private readonly queued = new Map<string, () => void>();
  /** What `close` returns, for each session queued or running. */
  private readonly waiting = new Map<string, Promise<void>>();
  private current: { sessionId: string; abort: AbortController } | undefined;
  private worker: Promise<void> | undefined;

  constructor(options: SessionCloserOptions) {
    this.db = options.db;
    this.scope = options.scope;
    this.memory = options.memory;
    this.llm = options.llm;
    this.now = options.now;
    this.partTokens = options.partTokens;
    this.threadTokens = options.threadTokens;
    this.newId = options.newId ?? randomUUID;
  }

  /**
   * Runs step 2 for a closed session, unless it is done, stuck or already
   * queued or running (then it joins that). Resolves when its run is over;
   * never rejects: a failure is counted and logged.
   */
  close(sessionId: string): Promise<void> {
    const waiting = this.waiting.get(sessionId);
    if (waiting) return waiting;
    const done = new Promise<void>((resolve) => {
      this.queued.set(sessionId, resolve);
    });
    this.waiting.set(sessionId, done);
    this.worker ??= this.work();
    return done;
  }

  /** Step 2 for every closed session not done or stuck. Never rejects. */
  async retryPending(): Promise<void> {
    let pending: { id: string }[];
    try {
      pending = this.db
        .prepare(
          `SELECT id FROM sessions
           WHERE user_id = ? AND character_id = ? AND ended_at IS NOT NULL
             AND memory_done_at IS NULL AND memory_failures < ?`,
        )
        .all(this.scope.userId, this.scope.characterId, MAX_FAILURES) as {
        id: string;
      }[];
    } catch (error) {
      console.error(`Failed to find closes to retry: ${errorKind(error)}`);
      return;
    }
    await Promise.all(pending.map(({ id }) => this.close(id)));
  }

  /** Whether a close is queued or running. */
  get busy(): boolean {
    return this.worker !== undefined;
  }

  /** Resolves once no close is queued or running. Never rejects. */
  async idle(): Promise<void> {
    while (this.worker) await this.worker;
  }

  /**
   * Stops the run in progress and drops the queue, leaving them for a retry;
   * an aborted run is not counted as a failure. Resolves when it has stopped.
   */
  async abortAll(): Promise<void> {
    for (const [sessionId, resolve] of this.queued) {
      this.waiting.delete(sessionId);
      resolve();
    }
    this.queued.clear();
    const current = this.current;
    if (!current) return;
    current.abort.abort();
    await this.waiting.get(current.sessionId);
  }

  /**
   * Drops one session's close, queued or running (its conversation was
   * deleted); a run in progress is stopped and its unfinished results
   * discarded. Resolves when it has stopped.
   */
  async forget(sessionId: string): Promise<void> {
    const resolve = this.queued.get(sessionId);
    if (resolve) {
      this.queued.delete(sessionId);
      this.waiting.delete(sessionId);
      resolve();
      return;
    }
    const current = this.current;
    if (current?.sessionId !== sessionId) return;
    current.abort.abort();
    await this.waiting.get(sessionId);
  }

  private async work(): Promise<void> {
    try {
      // Closes asked for together (entry closes the open session and retries
      // older ones in one step) are all queued before the first is picked.
      await Promise.resolve();
      while (this.queued.size > 0) {
        const sessionId = this.earliestQueued();
        const resolve = this.queued.get(sessionId)!;
        this.queued.delete(sessionId);
        const abort = new AbortController();
        this.current = { sessionId, abort };
        await this.run(sessionId, abort.signal);
        this.current = undefined;
        this.waiting.delete(sessionId);
        resolve();
      }
    } finally {
      // In the same step as the queue was found empty, so a close asked for
      // right after starts a new worker instead of waiting on this one.
      this.worker = undefined;
    }
  }

  /** The queued session that ended first; an unknown one goes first, to be skipped. */
  private earliestQueued(): string {
    let earliest: { id: string; at: number } | undefined;
    for (const id of this.queued.keys()) {
      let at = -Infinity;
      try {
        at = this.session(id)?.ended_at ?? -Infinity;
      } catch {
        // Run it first: its own run reports the error.
      }
      if (!earliest || at < earliest.at) earliest = { id, at };
    }
    return earliest!.id;
  }

  private async run(sessionId: string, signal: AbortSignal): Promise<void> {
    try {
      const session = this.session(sessionId);
      if (
        !session ||
        session.ended_at === null ||
        session.memory_done_at !== null ||
        session.memory_failures >= MAX_FAILURES
      ) {
        return;
      }
      const turns = this.turns(sessionId);
      await this.memory.ingest(this.scope, sessionId, turns, { signal });
      const openThreads = this.openThreads(session);
      const requests = this.activeRequests(session);
      const result = await summarizeSession(
        this.llm,
        { turns, openThreads, requests },
        {
          partTokens: this.partTokens,
          threadTokens: this.threadTokens,
          signal,
        },
      );
      signal.throwIfAborted();
      this.finish(sessionId, turns, result);
    } catch (error) {
      if (signal.aborted) return;
      if (modelProblem(error)) {
        console.error(
          `Closing a session waits for the model: ${errorKind(error)}`,
        );
        return;
      }
      try {
        this.countFailure(sessionId);
      } catch (countError) {
        console.error(
          `Failed to count a failed close: ${errorKind(countError)}`,
        );
      }
      console.error(`Closing a session failed: ${errorKind(error)}`);
    }
  }

  private finish(
    sessionId: string,
    turns: Turn[],
    result: Awaited<ReturnType<typeof summarizeSession>>,
  ): void {
    const now = this.now();
    transaction(this.db, () => {
      // Deleted, or finished by another run, while the model worked.
      const session = this.session(sessionId);
      if (!session || session.memory_done_at !== null) return;
      // A session closed late still dates its threads from its own end.
      const from = session.ended_at ?? now;
      const insert = this.db.prepare(
        `INSERT INTO threads (id, user_id, character_id, text, source_session_id,
                              event_date, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const thread of result.opened) {
        insert.run(
          this.newId(),
          this.scope.userId,
          this.scope.characterId,
          thread.text,
          sessionId,
          thread.eventDate,
          threadExpiry(thread.eventDate, from, now),
          now,
        );
      }
      const resolve = this.db.prepare(
        `UPDATE threads SET closed_at = ?
         WHERE id = ? AND user_id = ? AND character_id = ? AND closed_at IS NULL`,
      );
      for (const id of result.resolved) {
        resolve.run(now, id, this.scope.userId, this.scope.characterId);
      }
      const withdraw = this.db.prepare(
        `UPDATE standing_requests SET withdrawn_at = ?
         WHERE id = ? AND user_id = ? AND character_id = ? AND withdrawn_at IS NULL`,
      );
      for (const id of result.withdrawn) {
        // Dated, like a new request, at the session's end: the time the user
        // said it, not the time a late step 2 ran.
        withdraw.run(from, id, this.scope.userId, this.scope.characterId);
      }
      const request = this.db.prepare(
        `INSERT INTO standing_requests
           (id, user_id, character_id, text, source_session_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const text of this.newRequests(result.requested, turns, from)) {
        // Dated at its session's end, so one closed late doesn't outrank
        // what the user asked since.
        request.run(
          this.newId(),
          this.scope.userId,
          this.scope.characterId,
          text,
          sessionId,
          from,
        );
      }
      // Only the newest stay active: an old one nobody restated gives way.
      this.db
        .prepare(
          `UPDATE standing_requests SET withdrawn_at = ?
           WHERE user_id = ? AND character_id = ? AND withdrawn_at IS NULL
             AND id NOT IN (
               SELECT id FROM standing_requests
               WHERE user_id = ? AND character_id = ? AND withdrawn_at IS NULL
               ORDER BY created_at DESC, rowid DESC LIMIT ?
             )`,
        )
        .run(
          from,
          this.scope.userId,
          this.scope.characterId,
          this.scope.userId,
          this.scope.characterId,
          MAX_ACTIVE_REQUESTS,
        );
      this.db
        .prepare(
          "UPDATE sessions SET summary = ?, memory_done_at = ? WHERE id = ?",
        )
        .run(result.summary, now, sessionId);
    });
  }

  /**
   * The requests worth keeping: the user's own words, from one of the
   * session's user lines (a model paraphrases, or takes her line or a
   * one-off for one), not one already active, and not one the user took
   * back after this session ended.
   */
  private newRequests(
    requested: string[],
    turns: Turn[],
    sessionEnd: number,
  ): string[] {
    const said = turns
      .filter((turn) => turn.role === "user")
      .map((turn) => normalizeRequest(turn.text));
    const rows = this.db
      .prepare(
        `SELECT text, withdrawn_at FROM standing_requests
         WHERE user_id = ? AND character_id = ?
           AND (withdrawn_at IS NULL OR withdrawn_at > ?)`,
      )
      .all(this.scope.userId, this.scope.characterId, sessionEnd) as {
      text: string;
    }[];
    const known = new Set(rows.map((row) => normalizeRequest(row.text)));
    return requested.filter((text) => {
      const quoted = normalizeRequest(text);
      // A word from a line ("보스") is not a request; "반말해" is.
      if ([...quoted].length < MIN_REQUEST_CHARS || known.has(quoted)) {
        return false;
      }
      known.add(quoted);
      return said.some((line) => line.includes(quoted));
    });
  }

  private countFailure(sessionId: string): void {
    this.db
      .prepare(
        `UPDATE sessions SET memory_failures = memory_failures + 1
         WHERE id = ? AND memory_done_at IS NULL`,
      )
      .run(sessionId);
  }

  private session(sessionId: string): SessionRow | undefined {
    return this.db
      .prepare(
        `SELECT id, started_at, ended_at, memory_done_at, memory_failures FROM sessions
         WHERE id = ? AND user_id = ? AND character_id = ?`,
      )
      .get(sessionId, this.scope.userId, this.scope.characterId) as
      | SessionRow
      | undefined;
  }

  private turns(sessionId: string): Turn[] {
    return this.db
      .prepare(
        `SELECT id, role, text, at FROM turns
         WHERE session_id = ? ORDER BY at, rowid`,
      )
      .all(sessionId) as Turn[];
  }

  /** Active standing requests from earlier sessions, newest first. */
  private activeRequests(session: SessionRow): StandingRequest[] {
    return this.db
      .prepare(
        `SELECT r.id, r.text FROM standing_requests r
         LEFT JOIN sessions s ON s.id = r.source_session_id
         WHERE r.user_id = ? AND r.character_id = ? AND r.withdrawn_at IS NULL
           AND (r.source_session_id IS NULL OR s.ended_at <= ?)
         ORDER BY r.created_at DESC, r.rowid DESC`,
      )
      .all(
        this.scope.userId,
        this.scope.characterId,
        session.started_at,
      ) as StandingRequest[];
  }

  /**
   * Threads opened by sessions that ended before this one started, still
   * open and unexpired, newest first. A thread whose session was deleted
   * counts as earlier.
   */
  private openThreads(session: SessionRow): OpenThread[] {
    const rows = this.db
      .prepare(
        `SELECT t.id, t.text, t.event_date FROM threads t
         LEFT JOIN sessions s ON s.id = t.source_session_id
         WHERE t.user_id = ? AND t.character_id = ? AND t.closed_at IS NULL
           AND t.expires_at > ?
           AND (t.source_session_id IS NULL OR s.ended_at <= ?)
         ORDER BY t.created_at DESC LIMIT ?`,
      )
      .all(
        this.scope.userId,
        this.scope.characterId,
        this.now(),
        session.started_at,
        MAX_SHOWN_THREADS,
      ) as { id: string; text: string; event_date: string | null }[];
    return rows.map((row) => ({
      id: row.id,
      text: row.text,
      eventDate: row.event_date,
    }));
  }
}

/**
 * When a thread stops being raised: a while after its day (the end of that
 * day in local time), or a default lifetime after its session ended. Never
 * less than a day from now, so a thread is not born expired.
 */
export function threadExpiry(
  eventDate: string | null,
  sessionEnd: number,
  now: number,
): number {
  let expiry = sessionEnd + THREAD_LIFETIME_MS;
  if (eventDate !== null) {
    const [year, month, day] = eventDate.split("-").map(Number);
    expiry = new Date(year, month - 1, day + 1).getTime() + THREAD_GRACE_MS;
  }
  return Math.max(expiry, now + DAY_MS);
}

/** A request compared as the user typed it, give or take spacing, case and quote marks. */
function normalizeRequest(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”‘’「」『』]+|["'“”‘’「」『』.!?~。！？]+$/gu, "")
    .trim();
}
