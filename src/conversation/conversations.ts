/**
 * Sessions and the turns kept in them (docs/design.md 4.1). Server-only.
 *
 * Only a user line opens a session. Her line is written when the browser
 * reports its turn settled and heard; the reply text comes from the chat
 * route, never from the browser. Her lines nobody asked for (a greeting, a
 * silence remark) wait as held lines until a user line opens a session, and
 * are dropped at the next entry if none does.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { transaction } from "../db/sqlite";
import { errorKind } from "../server/error-kind";
import type { MemoryScope } from "../memory/types";

/** What a chat request answers, as Charivo's remote client sends it. */
export type ChatInput = {
  id: string;
  type: "user" | "direction" | "event";
};

export type Timers = {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

export type ConversationsOptions = {
  db: DatabaseSync;
  scope: MemoryScope;
  now: () => number;
  timers: Timers;
  /** A session ends this long after its last user line (N in 4.1). */
  idleMs: number;
  newId?: () => string;
  /**
   * Called after a session's bookkeeping close (step 1) commits, to start its
   * memory step. Must not throw.
   */
  onClosed?: (sessionId: string) => void;
};

type OpenSession = { id: string; last_user_at: number };

export class Conversations {
  private readonly db: DatabaseSync;
  private readonly scope: MemoryScope;
  private readonly now: () => number;
  private readonly timers: Timers;
  private readonly idleMs: number;
  private readonly newId: () => string;
  private readonly onClosed: (sessionId: string) => void;
  private idleTimer: unknown = undefined;
  /**
   * When this visit's entry was reported; 0 until one is, which makes
   * `liveLineCount` count more, never less.
   */
  private visitStartedAt = 0;

  constructor(options: ConversationsOptions) {
    this.db = options.db;
    this.scope = options.scope;
    this.now = options.now;
    this.timers = options.timers;
    this.idleMs = options.idleMs;
    this.newId = options.newId ?? randomUUID;
    this.onClosed = options.onClosed ?? (() => {});
    // A session left open by a server that stopped still ends on time.
    this.armIdleTimer();
  }

  /**
   * Writes a user line before the model is asked, opening a session if none
   * is open. Writing the same input twice (a tool round repeats it) keeps the
   * first.
   */
  userLine(inputId: string, text: string): void {
    this.closeIfIdle();
    const at = this.now();
    transaction(this.db, () => {
      let session = this.openSession();
      if (session && this.turnOf(session.id, inputId)) return;
      session ??= this.startSession(at);
      this.insertTurn(session.id, "user", text, at, inputId);
      this.db
        .prepare("UPDATE sessions SET last_user_at = ? WHERE id = ?")
        .run(at, session.id);
    });
    this.armIdleTimer();
  }

  /** Keeps the reply the chat route sent, until the browser says how its turn settled. */
  replyProduced(input: ChatInput, text: string): void {
    const at = this.now();
    transaction(this.db, () => {
      const session = input.type === "user" ? this.openSession() : undefined;
      // A user line's reply belongs to the session that line is in.
      const sessionId =
        session && this.turnOf(session.id, input.id) ? session.id : null;
      this.db
        .prepare(
          `INSERT OR REPLACE INTO pending_replies
             (user_id, character_id, input_id, input_type, session_id, text, at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          this.scope.userId,
          this.scope.characterId,
          input.id,
          input.type,
          sessionId,
          text,
          at,
        );
    });
  }

  /**
   * The browser's report that a turn settled. A heard reply is written: into
   * its user line's session, or for a cue into the open session, or held
   * until a user line opens one. An unheard one is dropped. An input with no
   * kept reply (it failed, or was cut before its request) changes nothing.
   * Returns where her line was kept: in a session, held, or nowhere.
   */
  settled(inputId: string, heard: boolean): "session" | "held" | null {
    this.closeIfIdle();
    return transaction(this.db, () => {
      const pending = this.db
        .prepare(
          `SELECT input_type, session_id, text, at FROM pending_replies
           WHERE user_id = ? AND character_id = ? AND input_id = ?`,
        )
        .get(this.scope.userId, this.scope.characterId, inputId) as
        | {
            input_type: string;
            session_id: string | null;
            text: string;
            at: number;
          }
        | undefined;
      if (!pending) return null;
      this.db
        .prepare(
          `DELETE FROM pending_replies
           WHERE user_id = ? AND character_id = ? AND input_id = ?`,
        )
        .run(this.scope.userId, this.scope.characterId, inputId);
      if (!heard || pending.text.trim() === "") return null;

      const open = this.openSession();
      if (pending.input_type === "user") {
        // Its session closed meanwhile (the page was left): too late to add.
        if (pending.session_id !== null && open?.id === pending.session_id) {
          this.insertTurn(open.id, "assistant", pending.text, pending.at);
          return "session";
        }
        return null;
      }
      if (open) {
        this.insertTurn(open.id, "assistant", pending.text, pending.at);
        // The user can answer a greeting before it settles, so the session
        // may have opened after it.
        this.db
          .prepare(
            "UPDATE sessions SET started_at = MIN(started_at, ?) WHERE id = ?",
          )
          .run(pending.at, open.id);
        return "session";
      }
      this.db
        .prepare(
          `INSERT INTO held_lines (id, user_id, character_id, text, at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          this.newId(),
          this.scope.userId,
          this.scope.characterId,
          pending.text,
          pending.at,
        );
      return "held";
    });
  }

  /**
   * The app was opened. A session still open is from an earlier visit whose
   * page went without closing it; her lines nobody answered then are dropped.
   */
  entered(): void {
    this.visitStartedAt = this.now();
    this.closeOpenSession();
    transaction(this.db, () => {
      this.db
        .prepare(
          "DELETE FROM held_lines WHERE user_id = ? AND character_id = ?",
        )
        .run(this.scope.userId, this.scope.characterId);
      this.dropPendingReplies();
    });
  }

  /** The page is going: its session ends now, and no turn of it will settle. */
  left(): void {
    this.closeOpenSession();
    transaction(this.db, () => this.dropPendingReplies());
  }

  /**
   * Whether the user line just written goes on a conversation: an open
   * session has a line before it, or her greeting isn't reported yet.
   */
  underway(): boolean {
    const session = this.openSession();
    if (!session) return false;
    const { n } = this.db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM turns WHERE session_id = ?) +
                (SELECT COUNT(*) FROM pending_replies
                 WHERE user_id = ? AND character_id = ?) AS n`,
      )
      .get(session.id, this.scope.userId, this.scope.characterId) as {
      n: number;
    };
    return n > 1;
  }

  /**
   * How many lines of this visit the browser's history holds that no summary
   * covers yet: those of its sessions whose memory step hasn't finished, her
   * lines held for a session, and her replies not yet reported. A cue is
   * never in that history (Charivo keeps a direction ephemeral; only her
   * reply is stored), so it isn't counted. The chat
   * route sends only that many of the latest history lines (4.1: once a
   * session's memory step is done, it is the summary that carries it).
   */
  liveLineCount(): number {
    const { userId, characterId } = this.scope;
    const count = (sql: string, ...params: (string | number)[]) =>
      (this.db.prepare(sql).get(...params) as { n: number }).n;
    // The route keeps the latest lines, so from the earliest session not
    // yet summarized on, every line counts: a summarized session after it
    // (an earlier one failed its step) is in the browser's history between.
    // A conversation deleted this visit (closed, no lines left; every session
    // starts with a user line) is in that history too, so the count starts
    // after it: its lines must not be sent, and the ones before it wait for
    // their summaries.
    return (
      count(
        `SELECT COUNT(*) AS n FROM turns t JOIN sessions s ON s.id = t.session_id
         WHERE s.user_id = ? AND s.character_id = ?
           AND s.started_at >= (
             SELECT MIN(started_at) FROM sessions
             WHERE user_id = ? AND character_id = ? AND started_at >= ?
               AND (ended_at IS NULL OR memory_done_at IS NULL)
               AND started_at > coalesce((
                 SELECT MAX(d.started_at) FROM sessions d
                 WHERE d.user_id = ? AND d.character_id = ? AND d.started_at >= ?
                   AND d.ended_at IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM turns WHERE session_id = d.id)
               ), -1)
           )`,
        userId,
        characterId,
        userId,
        characterId,
        this.visitStartedAt,
        userId,
        characterId,
        this.visitStartedAt,
      ) +
      count(
        "SELECT COUNT(*) AS n FROM held_lines WHERE user_id = ? AND character_id = ?",
        userId,
        characterId,
      ) +
      count(
        "SELECT COUNT(*) AS n FROM pending_replies WHERE user_id = ? AND character_id = ?",
        userId,
        characterId,
      )
    );
  }

  /** When this visit started, by its entry; 0 before one is reported. */
  get visitStart(): number {
    return this.visitStartedAt;
  }

  /**
   * The last line said this visit, by either of them: in the open session,
   * held, or waiting to be reported. Null when there is none.
   */
  lastLineAt(): number | null {
    const { userId, characterId } = this.scope;
    const row = this.db
      .prepare(
        `SELECT MAX(at) AS at FROM (
           SELECT t.at FROM turns t JOIN sessions s ON s.id = t.session_id
           WHERE s.user_id = ? AND s.character_id = ? AND s.ended_at IS NULL
           UNION ALL
           SELECT at FROM held_lines WHERE user_id = ? AND character_id = ?
           UNION ALL
           SELECT at FROM pending_replies WHERE user_id = ? AND character_id = ?
         )`,
      )
      .get(userId, characterId, userId, characterId, userId, characterId) as {
      at: number | null;
    };
    return row.at;
  }

  /** Ends the open session if its last user line is `idleMs` old. */
  closeIfIdle(): void {
    const open = this.openSession();
    if (open && this.now() - open.last_user_at >= this.idleMs) {
      this.closeOpenSession();
    }
  }

  /**
   * Step 1 of a close (4.1): no LLM, one transaction. The session ends at its
   * last turn, and the relationship's `lastSeenAt` never moves back.
   */
  private closeOpenSession(): void {
    const closed = transaction(this.db, () => {
      const open = this.openSession();
      if (!open) return undefined;
      const { last } = this.db
        .prepare("SELECT MAX(at) AS last FROM turns WHERE session_id = ?")
        .get(open.id) as { last: number | null };
      const endedAt = last ?? open.last_user_at;
      this.db
        .prepare("UPDATE sessions SET ended_at = ? WHERE id = ?")
        .run(endedAt, open.id);
      this.db
        .prepare(
          `INSERT INTO relationship (user_id, character_id, last_seen_at, session_count)
           VALUES (?, ?, ?, 1)
           ON CONFLICT (user_id, character_id) DO UPDATE SET
             last_seen_at = MAX(COALESCE(last_seen_at, excluded.last_seen_at), excluded.last_seen_at),
             session_count = session_count + 1`,
        )
        .run(this.scope.userId, this.scope.characterId, endedAt);
      return open.id;
    });
    if (closed === undefined) return;
    this.clearIdleTimer();
    this.onClosed(closed);
  }

  private startSession(at: number): OpenSession {
    const held = this.db
      .prepare(
        `SELECT text, at FROM held_lines
         WHERE user_id = ? AND character_id = ? ORDER BY at, rowid`,
      )
      .all(this.scope.userId, this.scope.characterId) as {
      text: string;
      at: number;
    }[];
    const id = this.newId();
    this.db
      .prepare(
        `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        this.scope.userId,
        this.scope.characterId,
        Math.min(at, ...held.map((line) => line.at)),
        at,
      );
    // Her lines this visit that nobody had answered: the user's line answers
    // them, so they are stored with it.
    for (const line of held) {
      this.insertTurn(id, "assistant", line.text, line.at);
    }
    this.db
      .prepare("DELETE FROM held_lines WHERE user_id = ? AND character_id = ?")
      .run(this.scope.userId, this.scope.characterId);
    return { id, last_user_at: at };
  }

  private openSession(): OpenSession | undefined {
    return this.db
      .prepare(
        `SELECT id, last_user_at FROM sessions
         WHERE user_id = ? AND character_id = ? AND ended_at IS NULL`,
      )
      .get(this.scope.userId, this.scope.characterId) as
      | OpenSession
      | undefined;
  }

  private turnOf(sessionId: string, inputId: string): boolean {
    return (
      this.db
        .prepare("SELECT 1 FROM turns WHERE session_id = ? AND input_id = ?")
        .get(sessionId, inputId) !== undefined
    );
  }

  private insertTurn(
    sessionId: string,
    role: "user" | "assistant",
    text: string,
    at: number,
    inputId: string | null = null,
  ): void {
    this.db
      .prepare(
        `INSERT INTO turns (id, session_id, role, text, at, input_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(this.newId(), sessionId, role, text, at, inputId);
  }

  private dropPendingReplies(): void {
    this.db
      .prepare(
        "DELETE FROM pending_replies WHERE user_id = ? AND character_id = ?",
      )
      .run(this.scope.userId, this.scope.characterId);
  }

  private armIdleTimer(): void {
    this.clearIdleTimer();
    const open = this.openSession();
    if (!open) return;
    const delay = Math.max(0, open.last_user_at + this.idleMs - this.now());
    this.idleTimer = this.timers.setTimeout(() => {
      this.idleTimer = undefined;
      try {
        this.closeIfIdle();
        this.armIdleTimer();
      } catch (error) {
        // Retried lazily by the next request; never left unhandled.
        console.error(`Failed to close an idle session: ${errorKind(error)}`);
      }
    }, delay);
  }

  private clearIdleTimer(): void {
    if (this.idleTimer === undefined) return;
    this.timers.clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }
}
