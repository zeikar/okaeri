/**
 * A `Memory` that keeps everything in a Map and remembers each user line as
 * it is, with no model. The contract tests run against it as well as ours, to
 * keep the contract about the seam rather than about our implementation.
 */
import { randomUUID } from "node:crypto";

import { selectWithinBudget } from "./scoring";
import type { Memory, MemoryItem, MemoryScope, Turn } from "./types";

const key = (scope: MemoryScope) => `${scope.userId}\n${scope.characterId}`;

export class InMemoryMemory implements Memory {
  private readonly items = new Map<string, MemoryItem[]>();
  private readonly ingested = new Set<string>();

  async ingest(
    scope: MemoryScope,
    sessionId: string,
    turns: Turn[],
    opts: { signal?: AbortSignal } = {},
  ): Promise<void> {
    opts.signal?.throwIfAborted();
    for (const turn of turns) {
      const id = `${key(scope)}\n${sessionId}\n${turn.id}`;
      if (this.ingested.has(id)) continue;
      this.ingested.add(id);
      if (turn.role === "user") {
        this.scoped(scope).push({
          id: randomUUID(),
          text: turn.text,
          createdAt: turn.at,
        });
      }
    }
  }

  async recall(
    scope: MemoryScope,
    opts: { now: number; budgetTokens: number },
  ): Promise<MemoryItem[]> {
    const facts = this.scoped(scope).map((item) => ({
      ...item,
      importance: 0.5,
    }));
    return selectWithinBudget(facts, opts).map(({ id, text, createdAt }) => ({
      id,
      text,
      createdAt,
    }));
  }

  async list(scope: MemoryScope): Promise<MemoryItem[]> {
    return [...this.scoped(scope)].sort((a, b) => b.createdAt - a.createdAt);
  }

  async add(scope: MemoryScope, text: string): Promise<MemoryItem> {
    const item = { id: randomUUID(), text: text.trim(), createdAt: Date.now() };
    if (!item.text) throw new Error("A memory needs some text");
    this.scoped(scope).push(item);
    return item;
  }

  async remove(scope: MemoryScope, id: string): Promise<void> {
    this.items.set(
      key(scope),
      this.scoped(scope).filter((item) => item.id !== id),
    );
  }

  private scoped(scope: MemoryScope): MemoryItem[] {
    let items = this.items.get(key(scope));
    if (!items) {
      items = [];
      this.items.set(key(scope), items);
    }
    return items;
  }
}
