/**
 * Retrieval scoring, from Charivo's examples/companion: recency and
 * importance only. No keyword or vector relevance in the MVP (docs/design.md
 * 4.2): there is no query at session start.
 */
import { estimateTokens } from "./tokens";

const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;
const WEIGHTS = { recency: 0.5, importance: 0.5 };

export type ScoredFact = {
  id: string;
  text: string;
  /** 0..1: higher is more worth keeping under token pressure. */
  importance: number;
  createdAt: number;
};

/** 1 at `now`, halving every week; a future time counts as now. */
export function recencyDecay(createdAt: number, now: number): number {
  return Math.pow(2, -Math.max(0, now - createdAt) / HALF_LIFE_MS);
}

export function scoreFact(fact: ScoredFact, now: number): number {
  return (
    WEIGHTS.recency * recencyDecay(fact.createdAt, now) +
    WEIGHTS.importance * fact.importance
  );
}

/**
 * The best facts that fit `budgetTokens`, best first. A fact too big for
 * what is left is skipped, not a stop, so smaller ones after it still fit.
 */
export function selectWithinBudget<T extends ScoredFact>(
  facts: T[],
  opts: {
    now: number;
    budgetTokens: number;
    /** What each fact costs beyond its text where it is shown (an id, a date). */
    overheadTokens?: number;
  },
): T[] {
  const ranked = facts
    .map((fact) => ({ fact, score: scoreFact(fact, opts.now) }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.fact.createdAt - a.fact.createdAt ||
        (a.fact.id < b.fact.id ? -1 : a.fact.id > b.fact.id ? 1 : 0),
    );

  let remaining = opts.budgetTokens;
  const selected: T[] = [];
  for (const { fact } of ranked) {
    const tokens = estimateTokens(fact.text) + (opts.overheadTokens ?? 0);
    if (tokens <= remaining) {
      selected.push(fact);
      remaining -= tokens;
    }
  }
  return selected;
}
