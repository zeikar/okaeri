/**
 * Scores a run against its scenario's expectations, one verdict each, with
 * the configured model as the judge.
 */
import type { LLMConfig } from "../src/app/api/llm-config";
import { afterReasoning, isRecord, jsonValues } from "../src/llm/reply-json";
import { createProvider } from "../src/server/llm";
import { localTime, showTime, type Run } from "./harness";
import { ALWAYS_EXPECTED, type Scenario } from "./scenarios";

export type Verdict = { expectation: string; pass: boolean; why: string };

const SYSTEM = `You grade one visit in a Korean companion app. "She" is the companion character; "the user" talks to her. She remembers earlier visits through notes the app gives her, and knows the current time.

You are shown the earlier visits, the time now, this visit, and a numbered list of expectations about her lines in this visit. Judge each expectation on its own, strictly, from what she actually said. An expectation about something she must not do passes when she doesn't do it.

Answer with JSON only: {"verdicts":[{"pass":true,"why":"..."}]}, one entry per expectation, in order. "why" is one short sentence in Korean that quotes or points at the line it rests on.`;

export async function judge(
  scenario: Scenario,
  run: Run,
  config: LLMConfig,
): Promise<Verdict[]> {
  const expected = [...scenario.expect, ...ALWAYS_EXPECTED];
  const prompt = [
    "## Earlier visits",
    scenario.past.length === 0
      ? "(none: this is their first visit)"
      : scenario.past
          .map((visit) =>
            [
              `### ${showTime(localTime(visit.at))}`,
              ...visit.lines.flatMap(([user, her]) => [
                `User: ${user}`,
                `Her: ${her}`,
              ]),
            ].join("\n"),
          )
          .join("\n\n"),
    "",
    `## Now: ${showTime(localTime(scenario.now))}`,
    "",
    "## This visit",
    ...run.lines.map((line) =>
      line.who === "user"
        ? `User: ${line.text}`
        : line.who === "quiet"
          ? "(The user came in; she said nothing first.)"
          : `Her${line.spokeFirst ? " (speaking first, as the user came in)" : ""}: ${line.text}`,
    ),
    "",
    "## Expectations",
    ...expected.map((e, i) => `${i + 1}. ${e}`),
  ].join("\n");

  const provider = createProvider(config);
  for (let attempt = 1; ; attempt++) {
    const reply = await provider.generateResponse([
      { role: "system", content: SYSTEM },
      { role: "user", content: prompt },
    ]);
    const verdicts = readVerdicts(reply, expected);
    if (verdicts) return verdicts;
    if (attempt === 2) {
      throw new Error(
        `The judge's reply had no verdicts: ${reply.slice(0, 200)}`,
      );
    }
  }
}

function readVerdicts(reply: string, expect: string[]): Verdict[] | undefined {
  const text = afterReasoning(reply);
  if (text === undefined) return undefined;
  for (const value of jsonValues(text)) {
    if (!isRecord(value) || !Array.isArray(value.verdicts)) continue;
    const verdicts = value.verdicts;
    if (verdicts.length !== expect.length) continue;
    if (
      !verdicts.every(
        (v) =>
          isRecord(v) &&
          typeof v.pass === "boolean" &&
          typeof v.why === "string",
      )
    ) {
      continue;
    }
    return verdicts.map((v, i) => ({
      expectation: expect[i]!,
      pass: v.pass as boolean,
      why: v.why as string,
    }));
  }
  return undefined;
}
