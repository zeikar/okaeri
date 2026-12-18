import { describe, expect, it } from "vitest";
import { recencyDecay, selectWithinBudget, type ScoredFact } from "./scoring";
import { estimateTokens } from "./tokens";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_000 * DAY;

function fact(id: string, over: Partial<ScoredFact> = {}): ScoredFact {
  return { id, text: id, importance: 0.5, createdAt: NOW, ...over };
}

describe("recencyDecay", () => {
  it("is 1 now, a half after a week, and 1 for a future time", () => {
    expect(recencyDecay(NOW, NOW)).toBe(1);
    expect(recencyDecay(NOW - 7 * DAY, NOW)).toBeCloseTo(0.5);
    expect(recencyDecay(NOW + DAY, NOW)).toBe(1);
  });
});

describe("selectWithinBudget", () => {
  it("ranks by recency and importance together", () => {
    const picked = selectWithinBudget(
      [
        fact("old-minor", { createdAt: NOW - 30 * DAY, importance: 0.2 }),
        fact("new-minor", { importance: 0.2 }),
        fact("old-major", { createdAt: NOW - 30 * DAY, importance: 1 }),
        fact("new-major", { importance: 1 }),
      ],
      { now: NOW, budgetTokens: 100 },
    );
    expect(picked.map((f) => f.id)).toEqual([
      "new-major",
      "new-minor",
      "old-major",
      "old-minor",
    ]);
  });

  it("skips a fact too big for what is left and keeps filling", () => {
    const big = fact("big", { text: "x".repeat(40), importance: 1 });
    const small = fact("small", { text: "abcd", importance: 0 });
    const picked = selectWithinBudget([big, small], {
      now: NOW,
      budgetTokens: 5,
    });
    expect(picked.map((f) => f.id)).toEqual(["small"]);
  });

  it("stays within the budget", () => {
    const facts = Array.from({ length: 30 }, (_, i) =>
      fact(`f${i}`, { text: "기억 ".repeat(i + 1) }),
    );
    const picked = selectWithinBudget(facts, { now: NOW, budgetTokens: 50 });
    const used = picked.reduce((sum, f) => sum + estimateTokens(f.text), 0);
    expect(picked.length).toBeGreaterThan(0);
    expect(used).toBeLessThanOrEqual(50);
  });

  it("returns nothing for a zero budget", () => {
    expect(
      selectWithinBudget([fact("a")], { now: NOW, budgetTokens: 0 }),
    ).toEqual([]);
  });

  it("counts each fact's overhead where it is shown", () => {
    const facts = [fact("a"), fact("b")];
    const text = estimateTokens(facts[0]!.text);
    expect(
      selectWithinBudget(facts, {
        now: NOW,
        budgetTokens: 2 * text + 10,
        overheadTokens: 10,
      }),
    ).toHaveLength(1);
  });
});
