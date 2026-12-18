/**
 * The one token estimator every budget uses (docs/plan.md 4.2). Korean and
 * Japanese characters count as about a token each, which `length / 4` would
 * undercount several times over; everything else counts as four characters
 * to a token. An estimate, never exact, so budgets keep some slack.
 */
const WIDE_CHAR =
  /\p{Script=Hangul}|\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/gu;

export function estimateTokens(text: string): number {
  let wide = 0;
  let wideLength = 0;
  for (const match of text.matchAll(WIDE_CHAR)) {
    wide += 1;
    wideLength += match[0].length;
  }
  return wide + Math.ceil((text.length - wideLength) / 4);
}
