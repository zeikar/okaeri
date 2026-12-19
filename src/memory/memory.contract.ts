/**
 * The contract every `Memory` passes (docs/design.md 4.2). Call it inside a
 * `describe`. The factory's memory must remember each user line it ingests
 * as one item, so the tests can count.
 */
import { expect, it } from "vitest";

import { estimateTokens } from "./tokens";
import type { Memory, MemoryScope, Turn } from "./types";

const SCOPE: MemoryScope = { userId: "local", characterId: "okaeri" };
const OTHER: MemoryScope = { userId: "local", characterId: "someone-else" };

const turns: Turn[] = [
  { id: "t1", role: "user", text: "I have an interview on Friday", at: 1_000 },
  { id: "t2", role: "assistant", text: "Good luck!", at: 1_100 },
  { id: "t3", role: "user", text: "I like jasmine tea", at: 1_200 },
];

export function memoryContract(makeMemory: () => Memory): void {
  it("remembers what is ingested", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", turns);
    expect(await memory.list(SCOPE)).toHaveLength(2);
  });

  it("adds nothing when the same turns are ingested again", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", turns);
    await memory.ingest(SCOPE, "s1", turns);
    expect(await memory.list(SCOPE)).toHaveLength(2);
  });

  it("ingests only the turns added since, when a session grows", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", turns.slice(0, 2));
    await memory.ingest(SCOPE, "s1", turns);
    expect(await memory.list(SCOPE)).toHaveLength(2);
  });

  it("doesn't bring a removed item back when the same turns are ingested again", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", turns);
    const [removed] = await memory.list(SCOPE);
    await memory.remove(SCOPE, removed!.id);
    await memory.ingest(SCOPE, "s1", turns);

    const left = await memory.list(SCOPE);
    expect(left).toHaveLength(1);
    expect(left.map((item) => item.text)).not.toContain(removed!.text);
  });

  it("adds, lists newest first, and removes by hand", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", turns);
    const added = await memory.add(SCOPE, "  Calls her Kaeri  ");
    expect(added.text).toBe("Calls her Kaeri");
    expect((await memory.list(SCOPE))[0]).toEqual(added);

    await memory.remove(SCOPE, added.id);
    expect((await memory.list(SCOPE)).map((item) => item.id)).not.toContain(
      added.id,
    );
  });

  it("refuses an empty item", async () => {
    await expect(makeMemory().add(SCOPE, "   ")).rejects.toThrow();
  });

  it("keeps scopes apart", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", turns);
    await memory.add(OTHER, "Someone else's");
    expect(await memory.list(OTHER)).toHaveLength(1);
    await memory.remove(OTHER, (await memory.list(SCOPE))[0]!.id);
    expect(await memory.list(SCOPE)).toHaveLength(2);
  });

  it("recalls within the budget", async () => {
    const memory = makeMemory();
    for (let i = 0; i < 20; i++) {
      await memory.add(SCOPE, `기억 ${i}: ${"차를 좋아함 ".repeat(i % 5)}`);
    }
    const recalled = await memory.recall(SCOPE, {
      now: Date.now(),
      budgetTokens: 40,
    });
    const used = recalled.reduce(
      (sum, item) => sum + estimateTokens(item.text),
      0,
    );
    expect(recalled.length).toBeGreaterThan(0);
    expect(used).toBeLessThanOrEqual(40);
  });
}
