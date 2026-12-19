/**
 * How the model's context is shared out among the calls that close a session
 * (docs/design.md 4.1: inputs are cut to fit the configured context size).
 * Estimates, from the shared token estimator, so each keeps some slack.
 */

/**
 * The instructions of one call (about 700) and its reply, with room for a
 * reasoning model's thinking before it: a reply cut off inside its
 * reasoning is a failed call.
 */
const RESERVED_TOKENS = 2_500;

export type CloseBudgets = {
  /** The new lines of one memory extractor call. */
  chunkTokens: number;
  /** The known notes one extractor call is shown, with their ids and dates. */
  factTokens: number;
  /** The earlier lines one extractor call gets as context. */
  contextTokens: number;
  /** The lines (or part summaries) one summary call reads. */
  partTokens: number;
  /** The open threads the final summary call is shown. */
  threadTokens: number;
};

export function closeBudgets(contextTokens: number): CloseBudgets {
  const room = Math.max(contextTokens - RESERVED_TOKENS, 1_000);
  return {
    chunkTokens: Math.floor(room * 0.45),
    factTokens: Math.floor(room * 0.3),
    contextTokens: Math.floor(room * 0.15),
    partTokens: Math.floor(room * 0.6),
    threadTokens: Math.floor(room * 0.25),
  };
}
