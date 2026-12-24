/**
 * What the memory screen reads and changes (docs/design.md 4.5): memory items,
 * session summaries, open threads and standing requests, each deletable;
 * the kept conversations, deletable, with a retry for a stuck close; and
 * whether she speaks first. A deletion takes the record out of every later
 * prompt, since her context is built fresh on each line. Server-only.
 */
import type { DatabaseSync } from "node:sqlite";

import { MAX_FAILURES } from "../conversation/session-closer";
import { transaction } from "../db/sqlite";
import type { MemoryScope } from "../memory/types";
import type { MemoryView } from "../app/lib/memory-view";
import type { App } from "./app";
import { host } from "./host";

/** `OKAERI_SPEAK_FIRST=off` (docs/design.md 4.3). */
export function speakFirstLockedOff(): boolean {
  return host().env().OKAERI_SPEAK_FIRST?.trim().toLowerCase() === "off";
}

/** The speaking-first toggle in the settings sheet; on until turned off. */
export function storedSpeakFirst(
  db: DatabaseSync,
  scope: MemoryScope,
): boolean {
  const row = db
    .prepare(
      `SELECT speak_first FROM relationship
       WHERE user_id = ? AND character_id = ?`,
    )
    .get(scope.userId, scope.characterId) as
    | { speak_first: number }
    | undefined;
  return row === undefined || row.speak_first !== 0;
}

export async function readMemory(app: App): Promise<MemoryView> {
  const { db, scope } = app;
  const items = await app.memory.list(scope);
  const threads = db
    .prepare(
      `SELECT id, text, event_date FROM threads
       WHERE user_id = ? AND character_id = ? AND closed_at IS NULL
         AND expires_at > ?
       ORDER BY created_at DESC, rowid DESC`,
    )
    .all(scope.userId, scope.characterId, app.now()) as {
    id: string;
    text: string;
    event_date: string | null;
  }[];
  const requests = db
    .prepare(
      `SELECT id, text FROM standing_requests
       WHERE user_id = ? AND character_id = ? AND withdrawn_at IS NULL
       ORDER BY created_at DESC, rowid DESC`,
    )
    .all(scope.userId, scope.characterId) as { id: string; text: string }[];
  const sessions = db
    .prepare(
      `SELECT s.id, s.started_at, s.ended_at, s.summary, s.memory_done_at,
              s.memory_failures,
              (SELECT count(*) FROM turns t WHERE t.session_id = s.id) AS lines
       FROM sessions s
       WHERE s.user_id = ? AND s.character_id = ?
       ORDER BY s.started_at DESC`,
    )
    .all(scope.userId, scope.characterId) as {
    id: string;
    started_at: number;
    ended_at: number | null;
    summary: string | null;
    memory_done_at: number | null;
    memory_failures: number;
    lines: number;
  }[];
  return {
    speakFirst: {
      on: storedSpeakFirst(db, scope),
      lockedOff: speakFirstLockedOff(),
    },
    items: [...items]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ id, text, createdAt }) => ({ id, text, createdAt })),
    threads: threads.map((t) => ({
      id: t.id,
      text: t.text,
      date: t.event_date,
    })),
    requests,
    sessions: sessions.map((s) => ({
      id: s.id,
      startedAt: s.started_at,
      status:
        s.ended_at === null
          ? "open"
          : s.memory_done_at !== null
            ? "done"
            : s.memory_failures >= MAX_FAILURES
              ? "stuck"
              : "closing",
      lines: s.lines,
      summary: s.summary,
    })),
  };
}

export async function addItem(app: App, text: string): Promise<void> {
  await app.memory.add(app.scope, text);
}

export async function deleteItem(app: App, id: string): Promise<void> {
  await app.memory.remove(app.scope, id);
}

export function deleteThread(app: App, id: string): void {
  run(app, "DELETE FROM threads WHERE id = ?", id);
}

export function deleteRequest(app: App, id: string): void {
  run(app, "DELETE FROM standing_requests WHERE id = ?", id);
}

export function deleteSummary(app: App, sessionId: string): void {
  run(app, "UPDATE sessions SET summary = NULL WHERE id = ?", sessionId);
}

/**
 * Deletes a closed session's kept lines (docs/design.md 4.1). Its memory step
 * is over: never retried, and a run in progress is stopped, its unfinished
 * results discarded. What it already wrote stays, as do the session's
 * summary, threads and requests, each deletable on its own. The session the
 * visit is in can't be deleted: its lines are still being written.
 */
export async function deleteConversation(
  app: App,
  sessionId: string,
): Promise<void> {
  const { db, scope } = app;
  transaction(db, () => {
    const session = db
      .prepare(
        `SELECT ended_at FROM sessions
         WHERE id = ? AND user_id = ? AND character_id = ?`,
      )
      .get(sessionId, scope.userId, scope.characterId) as
      | { ended_at: number | null }
      | undefined;
    if (!session) return;
    if (session.ended_at === null) {
      throw new OpenSessionError("The session is still open");
    }
    db.prepare("DELETE FROM turns WHERE session_id = ?").run(sessionId);
    db.prepare(
      `UPDATE sessions SET memory_done_at = coalesce(memory_done_at, ?)
       WHERE id = ?`,
    ).run(app.now(), sessionId);
  });
  await app.closer.forget(sessionId);
}

/** Runs a stuck session's memory step again, with its failures forgotten. */
export function retrySession(app: App, sessionId: string): void {
  const { db, scope } = app;
  const changed = db
    .prepare(
      `UPDATE sessions SET memory_failures = 0
       WHERE id = ? AND user_id = ? AND character_id = ?
         AND ended_at IS NOT NULL AND memory_done_at IS NULL`,
    )
    .run(sessionId, scope.userId, scope.characterId).changes;
  if (changed > 0) void app.closer.close(sessionId);
}

export function setSpeakFirst(app: App, on: boolean): void {
  app.db
    .prepare(
      `INSERT INTO relationship (user_id, character_id, speak_first)
       VALUES (?, ?, ?)
       ON CONFLICT (user_id, character_id) DO UPDATE SET speak_first = excluded.speak_first`,
    )
    .run(app.scope.userId, app.scope.characterId, on ? 1 : 0);
}

export class OpenSessionError extends Error {
  override name = "OpenSessionError";
}

/** One statement on a row of this scope. */
function run(app: App, sql: string, id: string): void {
  app.db
    .prepare(`${sql} AND user_id = ? AND character_id = ?`)
    .run(id, app.scope.userId, app.scope.characterId);
}
