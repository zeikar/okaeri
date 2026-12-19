/**
 * `pnpm eval`: plays every scenario against the configured model and judges
 * her lines (docs/plan.md 7, step 5). Paid calls, so never part of
 * `pnpm test`. Writes a report to `.data/eval/`; a failing scenario fails
 * its test, so `pnpm eval -t <name>` reruns one.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { readLLMConfig } from "../src/app/api/llm-config";
import { runScenario, showTime, type Run } from "./harness";
import { judge, readJudge, type Verdict } from "./judge";
import { SCENARIOS, type Kind, type Scenario } from "./scenarios";

// Next reads it for the app; here it is read the same way, without
// overriding what the shell already set.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
// The scenarios are Korean, written for Kaeri, whichever character is set.
process.env.OKAERI_CHARACTER = "okaeri";

const llm = readLLMConfig();
if (!llm.ok) throw new Error(llm.error);
const config = llm.config;
const grader = readJudge(config);

type Outcome = {
  scenario: Scenario;
  run: Run;
  verdicts?: Verdict[];
  error?: string;
};
const outcomes: Outcome[] = [];

// A local server answers one request at a time: scenarios side by side
// would only queue there, and time out. Hers or the judge's.
const group = config.baseURL || grader.local ? describe : describe.concurrent;

group("okaeri", () => {
  for (const scenario of SCENARIOS) {
    it(`${scenario.kind}: ${scenario.name}`, async () => {
      const run: Run = { lines: [], prompts: [], memory: "" };
      const outcome: Outcome = { scenario, run };
      outcomes.push(outcome);
      try {
        await runScenario(scenario, config, run);
        outcome.verdicts = await judge(scenario, run, grader);
      } catch (error) {
        outcome.error = error instanceof Error ? error.message : String(error);
        throw error;
      }
      const failed = outcome.verdicts.filter((v) => !v.pass);
      expect(
        failed.map((v) => `${v.expectation}: ${v.why}`),
        transcript(run),
      ).toEqual([]);
    });
  }
});

afterAll(() => {
  if (outcomes.length === 0) return;
  const dir = join(".data", "eval");
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const path = join(dir, `${stamp}.md`);
  writeFileSync(path, report(outcomes));
  console.log(`\n${summary(outcomes)}\nReport: ${path}`);
});

function passed(outcome: Outcome): boolean {
  return !!outcome.verdicts && outcome.verdicts.every((v) => v.pass);
}

function summary(all: Outcome[]): string {
  const kinds: Kind[] = ["recall", "restraint", "invention", "time"];
  const rows = kinds
    .map((kind) => {
      const of = all.filter((o) => o.scenario.kind === kind);
      return of.length === 0
        ? undefined
        : `${kind}: ${of.filter(passed).length}/${of.length}`;
    })
    .filter(Boolean);
  return `${config.model}, judged by ${grader.name}: ${all.filter(passed).length}/${all.length} scenarios passed (${rows.join(", ")})`;
}

function transcript(run: Run): string {
  return run.lines
    .map((line) =>
      line.who === "user"
        ? `User: ${line.text}`
        : line.who === "quiet"
          ? "(quiet)"
          : `Her: ${line.text}`,
    )
    .join("\n");
}

function report(all: Outcome[]): string {
  const order = SCENARIOS.map((s) => s.name);
  const sorted = [...all].sort(
    (a, b) => order.indexOf(a.scenario.name) - order.indexOf(b.scenario.name),
  );
  return [
    `# Evaluation, ${showTime(Date.now())}`,
    "",
    summary(all),
    "",
    ...sorted.flatMap((o) => [
      `## ${passed(o) ? "PASS" : "FAIL"} ${o.scenario.kind}: ${o.scenario.name}`,
      "",
      `Now: ${o.scenario.now}`,
      "",
      "```",
      transcript(o.run),
      "```",
      "",
      ...(o.verdicts ?? []).map(
        (v) => `- ${v.pass ? "✓" : "✗"} ${v.expectation} — ${v.why}`,
      ),
      ...(o.error ? [`- Error: ${o.error}`] : []),
      ...(!o.verdicts && !o.error
        ? ["- No result: it timed out, or the run stopped."]
        : []),
      "",
      "<details><summary>What she had</summary>",
      "",
      "```",
      o.run.memory || "(stopped before the earlier visits were closed)",
      "",
      // Her system messages as sent: her context, after its budgets, the
      // situation and the cue. History lines are in the transcript.
      ...o.run.prompts.flatMap((prompt, i) => [
        `--- Her line ${i + 1} ---`,
        prompt
          .filter((m) => m.role === "system")
          .map((m) => m.content)
          .join("\n\n"),
      ]),
      "```",
      "",
      "</details>",
      "",
    ]),
  ].join("\n");
}
