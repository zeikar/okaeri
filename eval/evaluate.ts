/**
 * `pnpm eval`: plays every scenario of a set against the configured model
 * and judges her lines (docs/design.md 4.8). Paid calls, so never part of
 * `pnpm test`. Writes a report to `.data/eval/`; a failing scenario fails
 * its test, so `pnpm eval stella -t <name>` reruns one.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { readLLMConfig } from "../src/app/api/llm-config";
import { runScenario, showTime, type Run } from "./harness";
import { judge, readJudge, type Verdict } from "./judge";
import type { EvalSet, Kind, Scenario } from "./scenario";

type Outcome = {
  scenario: Scenario;
  run: Run;
  verdicts?: Verdict[];
  error?: string;
};

/** Declares the set's tests; one set per test file, which has its own env. */
export function evaluate(set: EvalSet): void {
  // The app's main process reads it in dev; here it is read the same way,
  // without overriding what the shell already set.
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  // The set is written for one character, whichever is set for the app.
  process.env.OKAERI_CHARACTER = set.character;

  const llm = readLLMConfig();
  if (!llm.ok) throw new Error(llm.error);
  const config = llm.config;
  const grader = readJudge(config);
  const outcomes: Outcome[] = [];

  // A local server answers one request at a time: scenarios side by side
  // would only queue there, and time out. Hers or the judge's.
  const group = config.baseURL || grader.local ? describe : describe.concurrent;

  group(set.character, () => {
    for (const scenario of set.scenarios) {
      it(`${scenario.kind}: ${scenario.name}`, async () => {
        const run: Run = { lines: [], prompts: [], memory: "" };
        const outcome: Outcome = { scenario, run };
        outcomes.push(outcome);
        try {
          await runScenario(set, scenario, config, run);
          outcome.verdicts = await judge(set, scenario, run, grader);
        } catch (error) {
          outcome.error =
            error instanceof Error ? error.message : String(error);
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
    const path = join(dir, `${stamp}-${set.character}.md`);
    const line = `${set.character} on ${config.model}, judged by ${grader.name}: ${tally(outcomes)}`;
    writeFileSync(path, report(set, line, outcomes));
    console.log(`\n${line}\nReport: ${path}`);
  });
}

function passed(outcome: Outcome): boolean {
  return !!outcome.verdicts && outcome.verdicts.every((v) => v.pass);
}

function tally(all: Outcome[]): string {
  const kinds: Kind[] = ["recall", "restraint", "invention", "time"];
  const rows = kinds
    .map((kind) => {
      const of = all.filter((o) => o.scenario.kind === kind);
      return of.length === 0
        ? undefined
        : `${kind}: ${of.filter(passed).length}/${of.length}`;
    })
    .filter(Boolean);
  return `${all.filter(passed).length}/${all.length} scenarios passed (${rows.join(", ")})`;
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

function report(set: EvalSet, summary: string, all: Outcome[]): string {
  const order = set.scenarios.map((s) => s.name);
  const sorted = [...all].sort(
    (a, b) => order.indexOf(a.scenario.name) - order.indexOf(b.scenario.name),
  );
  return [
    `# Evaluation, ${showTime(Date.now())}`,
    "",
    summary,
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
