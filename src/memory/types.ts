/**
 * The memory seam (docs/design.md 4.2). It sits at the level open-source memory
 * libraries work at (add a conversation, search, list, delete), so one of them
 * can be wrapped without adopting our fact model. Sessions, summaries, threads
 * and the relationship belong to the app, not to `Memory`.
 */

/** Whose memory: the user and character pair a record belongs to. */
export type MemoryScope = {
  userId: string;
  characterId: string;
};

/** One line of a session. Ids and times come from the app, not Charivo. */
export type Turn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Epoch ms. */
  at: number;
};

export type MemoryItem = {
  id: string;
  text: string;
  /** Epoch ms: when it was said, or added by hand. */
  createdAt: number;
};

export interface Memory {
  /**
   * A session's turns so far. Turns already ingested are skipped; earlier
   * ones may be read as context. Rejects when a pass fails or `signal`
   * aborts; the passes before it stay committed, and a retry picks up from
   * the turns not yet ingested.
   */
  ingest(
    scope: MemoryScope,
    sessionId: string,
    turns: Turn[],
    opts?: { signal?: AbortSignal },
  ): Promise<void>;
  /** What to put in the prompt, within an estimated token budget. */
  recall(
    scope: MemoryScope,
    opts: { now: number; budgetTokens: number },
  ): Promise<MemoryItem[]>;
  /** Everything, newest first. */
  list(scope: MemoryScope): Promise<MemoryItem[]>;
  add(scope: MemoryScope, text: string): Promise<MemoryItem>;
  /** Permanent: the text is deleted, and ingesting the same turns again doesn't restore it. */
  remove(scope: MemoryScope, id: string): Promise<void>;
}
