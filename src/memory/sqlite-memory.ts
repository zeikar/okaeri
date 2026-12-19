/**
 * Our `Memory` (docs/design.md 4.2) on `node:sqlite`, adapted from the store
 * Charivo's examples/companion had before commit 9438a2f5: facts and an ingest
 * ledger, no embeddings, soft deletion, supersede links or migrations.
 * Server-only.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { transaction } from "../db/sqlite";

import {
  checkCandidates,
  type Candidate,
  type ExtractionInput,
  type FactExtractor,
} from "./extractor";
import { selectWithinBudget } from "./scoring";
import { estimateTokens } from "./tokens";
import type { Memory, MemoryItem, MemoryScope, Turn } from "./types";

/** A fact the user put there by hand outranks most extracted ones. */
const ADDED_BY_HAND_IMPORTANCE = 0.7;

/**
 * What a line costs in the extractor's prompt beyond its text: its id,
 * speaker and time as JSON.
 */
const TURN_OVERHEAD_TOKENS = 30;

/** What a known note costs in the extractor's prompt beyond its text. */
const NOTE_OVERHEAD_TOKENS = 15;

/**
 * Another pass, on another connection, ingested some of this chunk's turns
 * while this one waited on the model. Nothing was written; retry.
 */
export class IngestConflictError extends Error {
  override name = "IngestConflictError";
}

export type SqliteMemoryOptions = {
  db: DatabaseSync;
  extractor: FactExtractor;
  now?: () => number;
  newId?: () => string;
  /**
   * The most unprocessed turns one extractor call sees, in estimated tokens
   * including each line's overhead. With `factTokens`, the context turns and
   * the instructions, it must fit the model's context.
   */
  chunkTokens?: number;
  /** The most known facts one extractor call sees, in estimated tokens. */
  factTokens?: number;
  /** How many earlier turns a chunk gets as context, at most. */
  contextTurns?: number;
  /** The most the context turns may take, in estimated tokens with overhead. */
  contextTokens?: number;
};

type FactRow = {
  id: string;
  text: string;
  importance: number;
  created_at: number;
};

export class SqliteMemory implements Memory {
  private readonly db: DatabaseSync;
  private readonly extractor: FactExtractor;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly chunkTokens: number;
  private readonly factTokens: number;
  private readonly contextTurns: number;
  private readonly contextTokens: number;
  /** Settles when a session's passes so far are all done; never rejects. */
  private readonly running = new Map<string, Promise<void>>();

  constructor(options: SqliteMemoryOptions) {
    this.db = options.db;
    this.extractor = options.extractor;
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? randomUUID;
    this.chunkTokens = options.chunkTokens ?? 2_000;
    this.factTokens = options.factTokens ?? 1_000;
    this.contextTurns = options.contextTurns ?? 4;
    this.contextTokens = options.contextTokens ?? 500;
    // A deleted memory's text is overwritten, not left in free pages of the
    // file (docs/design.md 4.2: no hidden text stays behind).
    this.db.exec("PRAGMA secure_delete = ON");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS memory_facts (
        id                TEXT PRIMARY KEY,
        user_id           TEXT NOT NULL,
        character_id      TEXT NOT NULL,
        text              TEXT NOT NULL,
        importance        REAL NOT NULL,
        source_session_id TEXT,
        source_turn_id    TEXT,
        created_at        INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS memory_facts_scope
        ON memory_facts (user_id, character_id);

      CREATE TABLE IF NOT EXISTS memory_ingest_ledger (
        user_id      TEXT NOT NULL,
        character_id TEXT NOT NULL,
        session_id   TEXT NOT NULL,
        turn_id      TEXT NOT NULL,
        ingested_at  INTEGER NOT NULL,
        PRIMARY KEY (user_id, character_id, session_id, turn_id)
      );
    `);
  }

  async ingest(
    scope: MemoryScope,
    sessionId: string,
    turns: Turn[],
    opts: { signal?: AbortSignal } = {},
  ): Promise<void> {
    // One pass per session at a time: the next one starts from the ledger the
    // last one left, instead of paying for the same chunks again.
    const key = JSON.stringify([scope.userId, scope.characterId, sessionId]);
    const previous = this.running.get(key);
    const { signal } = opts;
    const run = (async () => {
      signal?.throwIfAborted();
      // The previous pass's failure is its own caller's to handle. An abort
      // stops the wait, not just the work after it.
      await untilSettledOrAborted(previous, signal);
      await this.ingestPass(scope, sessionId, turns, signal);
    })();
    // The next pass waits for this one and every one before it, so a pass
    // aborted while it waits doesn't let the next start beside a running one.
    const tail = Promise.allSettled([previous, run]).then(() => undefined);
    this.running.set(key, tail);
    void tail.then(() => {
      if (this.running.get(key) === tail) this.running.delete(key);
    });
    await run;
  }

  async recall(
    scope: MemoryScope,
    opts: { now: number; budgetTokens: number },
  ): Promise<MemoryItem[]> {
    return selectWithinBudget(this.facts(scope), opts).map(toItem);
  }

  async list(scope: MemoryScope): Promise<MemoryItem[]> {
    return this.facts(scope)
      .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1))
      .map(toItem);
  }

  async add(scope: MemoryScope, text: string): Promise<MemoryItem> {
    const trimmed = text.trim();
    if (!trimmed) throw new Error("A memory needs some text");
    const item = { id: this.newId(), text: trimmed, createdAt: this.now() };
    this.insertFact(scope, {
      ...item,
      importance: ADDED_BY_HAND_IMPORTANCE,
      sessionId: null,
      turnId: null,
    });
    return item;
  }

  async remove(scope: MemoryScope, id: string): Promise<void> {
    this.deleteFact(scope, id);
  }

  private async ingestPass(
    scope: MemoryScope,
    sessionId: string,
    given: Turn[],
    signal: AbortSignal | undefined,
  ): Promise<void> {
    // A repeated id is the same line: the first one counts.
    const seen = new Set<string>();
    const turns = given.filter(
      (turn) => !seen.has(turn.id) && seen.add(turn.id),
    );
    const done = this.ingestedTurnIds(scope, sessionId);
    const pending = turns.filter((turn) => !done.has(turn.id));
    const cost = (turn: Turn) =>
      estimateTokens(turn.text) + TURN_OVERHEAD_TOKENS;

    let next = 0;
    while (next < pending.length) {
      // A chunk always takes at least one turn, however long.
      const chunk = [pending[next]!];
      let used = cost(pending[next]!);
      next += 1;
      while (next < pending.length) {
        const tokens = cost(pending[next]!);
        if (used + tokens > this.chunkTokens) break;
        chunk.push(pending[next]!);
        used += tokens;
        next += 1;
      }
      await this.ingestChunk(scope, sessionId, turns, chunk, signal);
    }
  }

  /** One extractor call, then its facts and ledger rows in one transaction. */
  private async ingestChunk(
    scope: MemoryScope,
    sessionId: string,
    turns: Turn[],
    chunk: Turn[],
    signal: AbortSignal | undefined,
  ): Promise<void> {
    signal?.throwIfAborted();
    let candidates: Candidate[] = [];
    // A chunk of her lines alone has nothing to cite, so it costs no call.
    if (chunk.some((turn) => turn.role === "user")) {
      const first = turns.indexOf(chunk[0]!);
      const input: ExtractionInput = {
        turns: chunk,
        context: this.contextBefore(turns, first),
        facts: selectWithinBudget(this.facts(scope), {
          now: this.now(),
          budgetTokens: this.factTokens,
          overheadTokens: NOTE_OVERHEAD_TOKENS,
        }).map(({ id, text, createdAt }) => ({ id, text, createdAt })),
      };
      candidates = checkCandidates(
        await this.extractor.extract(input, signal),
        input,
      );
    }
    // Aborted while the model worked (the conversation was deleted): its
    // results are discarded.
    signal?.throwIfAborted();

    const at = new Map(chunk.map((turn) => [turn.id, turn.at]));
    transaction(this.db, () => {
      const done = this.ingestedTurnIds(scope, sessionId);
      if (chunk.some((turn) => done.has(turn.id))) {
        throw new IngestConflictError(
          "Another pass ingested some of these turns; retry",
        );
      }

      for (const candidate of candidates) {
        if (candidate.action !== "add") {
          // Removed by the user while the model was working: leave it gone.
          if (!this.deleteFact(scope, candidate.targetId)) continue;
          if (candidate.action === "retract") continue;
        }
        this.insertFact(scope, {
          id: this.newId(),
          text: candidate.text,
          importance: candidate.importance,
          createdAt: at.get(candidate.sourceTurnId)!,
          sessionId,
          turnId: candidate.sourceTurnId,
        });
      }

      const ingestedAt = this.now();
      const record = this.db.prepare(
        `INSERT INTO memory_ingest_ledger
           (user_id, character_id, session_id, turn_id, ingested_at)
         VALUES (?, ?, ?, ?, ?)`,
      );
      for (const turn of chunk) {
        record.run(
          scope.userId,
          scope.characterId,
          sessionId,
          turn.id,
          ingestedAt,
        );
      }
    });
  }

  private ingestedTurnIds(scope: MemoryScope, sessionId: string): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT turn_id FROM memory_ingest_ledger
         WHERE user_id = ? AND character_id = ? AND session_id = ?`,
      )
      .all(scope.userId, scope.characterId, sessionId) as Array<{
      turn_id: string;
    }>;
    return new Set(rows.map((row) => row.turn_id));
  }

  private facts(scope: MemoryScope) {
    const rows = this.db
      .prepare(
        `SELECT id, text, importance, created_at FROM memory_facts
         WHERE user_id = ? AND character_id = ?`,
      )
      .all(scope.userId, scope.characterId) as FactRow[];
    return rows.map((row) => ({
      id: row.id,
      text: row.text,
      importance: row.importance,
      createdAt: row.created_at,
    }));
  }

  private insertFact(
    scope: MemoryScope,
    fact: {
      id: string;
      text: string;
      importance: number;
      createdAt: number;
      sessionId: string | null;
      turnId: string | null;
    },
  ): void {
    this.db
      .prepare(
        `INSERT INTO memory_facts
           (id, user_id, character_id, text, importance,
            source_session_id, source_turn_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        fact.id,
        scope.userId,
        scope.characterId,
        fact.text,
        fact.importance,
        fact.sessionId,
        fact.turnId,
        fact.createdAt,
      );
  }

  /** The turns just before `first`, nearest first, within the context budget. */
  private contextBefore(turns: Turn[], first: number): Turn[] {
    const context: Turn[] = [];
    let used = 0;
    for (let i = first - 1; i >= 0 && context.length < this.contextTurns; i--) {
      const tokens = estimateTokens(turns[i]!.text) + TURN_OVERHEAD_TOKENS;
      if (used + tokens > this.contextTokens) break;
      context.unshift(turns[i]!);
      used += tokens;
    }
    return context;
  }

  /** True when a row was there to delete. */
  private deleteFact(scope: MemoryScope, id: string): boolean {
    const result = this.db
      .prepare(
        `DELETE FROM memory_facts
         WHERE id = ? AND user_id = ? AND character_id = ?`,
      )
      .run(id, scope.userId, scope.characterId);
    return Number(result.changes) > 0;
  }
}

function toItem(fact: { id: string; text: string; createdAt: number }) {
  return { id: fact.id, text: fact.text, createdAt: fact.createdAt };
}

/** Resolves once `previous` settles either way; rejects when `signal` aborts first. */
function untilSettledOrAborted(
  previous: Promise<void> | undefined,
  signal: AbortSignal | undefined,
): Promise<void> {
  const settled = (previous ?? Promise.resolve()).then(
    () => undefined,
    () => undefined,
  );
  if (!signal) return settled;
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
    void settled.then(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    });
  });
}
