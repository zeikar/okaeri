/**
 * What our `Memory` asks of a fact extractor (docs/design.md 4.2), and the check
 * every reply goes through before anything is written. The extractor is one
 * LLM call per chunk in production and a scripted fake in tests.
 */
import type { Turn } from "./types";

export type ShownFact = { id: string; text: string; createdAt: number };

export type ExtractionInput = {
  /** The unprocessed turns. A candidate must cite a user turn among them. */
  turns: Turn[];
  /** A few earlier turns, to read as context only. */
  context: Turn[];
  /** The facts an update or retract may name. */
  facts: ShownFact[];
};

export type Candidate =
  | { action: "add"; text: string; importance: number; sourceTurnId: string }
  | {
      action: "update";
      targetId: string;
      text: string;
      importance: number;
      sourceTurnId: string;
    }
  | { action: "retract"; targetId: string; sourceTurnId: string };

export interface FactExtractor {
  /** Rejects when the reply can't be used at all; nothing is written then. */
  extract(input: ExtractionInput, signal?: AbortSignal): Promise<Candidate[]>;
}

/** A fact longer than this is not a fact. */
export const MAX_FACT_CHARS = 300;

/**
 * Keeps the candidates the reply may act on, in order:
 * - it cites a user turn among the unprocessed ones, not a context-only one,
 *   nor her line;
 * - an add or update has text within `MAX_FACT_CHARS` and an importance in
 *   0..1;
 * - an update or retract names a fact the extractor was shown, no other
 *   candidate has already claimed it, and it is not newer than the
 *   candidate's source turn, so a stuck old session retried late can't
 *   overwrite a newer correction.
 */
export function checkCandidates(
  candidates: Candidate[],
  input: ExtractionInput,
): Candidate[] {
  const userTurns = new Map(
    input.turns.filter((t) => t.role === "user").map((t) => [t.id, t]),
  );
  const shown = new Map(input.facts.map((f) => [f.id, f]));
  const claimed = new Set<string>();
  const kept: Candidate[] = [];

  for (const candidate of candidates) {
    const source = userTurns.get(candidate.sourceTurnId);
    if (!source) continue;

    if (candidate.action !== "retract") {
      const text = candidate.text.trim();
      if (!text || text.length > MAX_FACT_CHARS) continue;
      const { importance } = candidate;
      if (!Number.isFinite(importance) || importance < 0 || importance > 1) {
        continue;
      }
    }

    if (candidate.action !== "add") {
      const target = shown.get(candidate.targetId);
      if (!target || claimed.has(target.id)) continue;
      if (target.createdAt > source.at) continue;
      claimed.add(target.id);
    }

    kept.push(
      candidate.action === "retract"
        ? candidate
        : { ...candidate, text: candidate.text.trim() },
    );
  }
  return kept;
}
