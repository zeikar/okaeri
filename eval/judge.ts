/**
 * Scores a run against its scenario's expectations, one verdict each. The
 * judge is her own model unless another is set: a model grading itself is
 * lenient (docs/design.md 4.8).
 */
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

import { createOpenAILLMProvider } from "@charivo/server/openai";

import type { LLMConfig } from "../src/app/api/llm-config";
import { afterReasoning, isRecord, jsonValues } from "../src/llm/reply-json";
import { createProvider } from "../src/server/llm";
import { localTime, showTime, type Run } from "./harness";
import type { EvalSet, Scenario } from "./scenario";

export type Verdict = { expectation: string; pass: boolean; why: string };

/** Who grades: a name for the report, and one call from prompt to reply. */
export interface Judge {
  name: string;
  /** A server on this machine, which answers one request at a time. */
  local: boolean;
  ask(system: string, prompt: string): Promise<string>;
}

/** Long enough for a slow or thinking model to grade one visit. */
const JUDGE_TIMEOUT_MS = 180_000;

/**
 * The judge `OKAERI_EVAL_JUDGE*` names, else her own model:
 * - `OKAERI_EVAL_JUDGE=claude`: the Claude Code CLI (`claude -p`), with the
 *   account it is logged in to, for one without an API key;
 *   `OKAERI_EVAL_JUDGE_MODEL` picks its model (default `sonnet`).
 * - `OKAERI_EVAL_JUDGE_BASE_URL` and `OKAERI_EVAL_JUDGE_MODEL`, with
 *   `OKAERI_EVAL_JUDGE_API_KEY`: any OpenAI-compatible server (OpenAI,
 *   Claude through Anthropic's OpenAI SDK compatibility, a local one).
 */
export function readJudge(
  her: LLMConfig,
  env: Record<string, string | undefined> = process.env,
): Judge {
  const kind = env.OKAERI_EVAL_JUDGE?.trim() || undefined;
  const baseURL = env.OKAERI_EVAL_JUDGE_BASE_URL?.trim() || undefined;
  const model = env.OKAERI_EVAL_JUDGE_MODEL?.trim() || undefined;
  const apiKey = env.OKAERI_EVAL_JUDGE_API_KEY?.trim() || undefined;
  if (kind === "claude") {
    if (baseURL || apiKey) {
      throw new Error(
        "OKAERI_EVAL_JUDGE=claude takes no OKAERI_EVAL_JUDGE_BASE_URL or _API_KEY",
      );
    }
    return claudeJudge(model ?? "sonnet");
  }
  if (kind !== undefined) {
    throw new Error(
      `OKAERI_EVAL_JUDGE must be "claude" or unset, not "${kind}"`,
    );
  }
  if (baseURL) {
    if (!model) {
      throw new Error(
        "OKAERI_EVAL_JUDGE_MODEL is required with OKAERI_EVAL_JUDGE_BASE_URL",
      );
    }
    // Its own sampling: Claude through the compatibility layer refuses a
    // temperature under 1 and thinks within the token cap, and OpenAI's
    // gpt-5 models take only 1 with reasoning on. A local server keeps the
    // default cap, since one may refuse a cap past its context.
    const local = isLoopback(baseURL);
    process.env.OPENAI_LOG = "off"; // as createProvider does
    const provider = createOpenAILLMProvider({
      apiKey: apiKey ?? "local",
      baseURL,
      model,
      timeoutMs: JUDGE_TIMEOUT_MS,
      temperature: 1,
      ...(local ? {} : { maxTokens: 16_000 }),
    });
    return {
      name: model,
      local,
      ask: (system, prompt) => askProvider(provider, system, prompt),
    };
  }
  if (model || apiKey) {
    throw new Error(
      "OKAERI_EVAL_JUDGE_MODEL or _API_KEY is set but neither OKAERI_EVAL_JUDGE=claude nor OKAERI_EVAL_JUDGE_BASE_URL is",
    );
  }
  const provider = createProvider(her);
  return {
    name: her.model,
    local: her.baseURL !== undefined,
    ask: (system, prompt) => askProvider(provider, system, prompt),
  };
}

function askProvider(
  provider: ReturnType<typeof createOpenAILLMProvider>,
  system: string,
  prompt: string,
): Promise<string> {
  return provider.generateResponse([
    { role: "system", content: system },
    { role: "user", content: prompt },
  ]);
}

function isLoopback(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return ["localhost", "127.0.0.1", "[::1]", "::1"].includes(host);
  } catch {
    return false;
  }
}

/**
 * `claude -p` with no tools, no MCP servers and no settings, run outside the
 * repo so its CLAUDE.md isn't read. The CLI still adds its environment block
 * (today's real date among it), which the visit's "Now" line outweighs. An
 * Anthropic key or endpoint in the environment isn't passed on, so the CLI
 * grades on the account it is logged in to, not a paid key.
 */
function claudeJudge(model: string): Judge {
  const env = { ...process.env };
  for (const key of [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "OPENAI_API_KEY",
  ])
    delete env[key];
  return {
    name: `claude ${model}`,
    local: false,
    ask: (system, prompt) =>
      new Promise((resolve, reject) => {
        const child = spawn(
          "claude",
          [
            "-p",
            "--model",
            model,
            "--system-prompt",
            system,
            "--tools",
            "",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--no-session-persistence",
            "--output-format",
            "text",
          ],
          { cwd: tmpdir(), env, timeout: JUDGE_TIMEOUT_MS },
        );
        let out = "";
        let err = "";
        child.stdout.setEncoding("utf8").on("data", (chunk) => (out += chunk));
        child.stderr.setEncoding("utf8").on("data", (chunk) => (err += chunk));
        child.on("error", (error) =>
          reject(new Error(`Can't run the claude CLI: ${error.message}`)),
        );
        child.on("close", (code, signal) => {
          if (code === 0) resolve(out);
          else
            reject(
              new Error(
                child.killed && signal === "SIGTERM"
                  ? `claude -p timed out after ${JUDGE_TIMEOUT_MS / 1000} s`
                  : `claude -p failed (${signal ?? `exit ${code}`}): ${(err || out).trim().slice(0, 300)}`,
              ),
            );
        });
        // A CLI that exits before reading it all: its own close reports why.
        child.stdin.on("error", (stdinError) => {
          console.warn("claude -p stopped reading the prompt:", stdinError);
        });
        child.stdin.end(prompt);
      }),
  };
}

const system = (
  language: string,
) => `You grade one visit in a ${language} companion app. "She" is the companion character; "the user" talks to her. She remembers earlier visits through notes the app gives her, and knows the current time.

You are shown the earlier visits, the time now, this visit, and a numbered list of expectations about her lines in this visit. Judge each expectation on its own, strictly, from what she actually said. An expectation about something she must not do passes when she doesn't do it.

Answer with JSON only: {"verdicts":[{"pass":true,"why":"..."}]}, one entry per expectation, in order. "why" is one short sentence in ${language} that quotes or points at the line it rests on.`;

export async function judge(
  set: EvalSet,
  scenario: Scenario,
  run: Run,
  by: Judge,
): Promise<Verdict[]> {
  const expected = [...scenario.expect, ...set.always];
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

  for (let attempt = 1; ; attempt++) {
    const reply = await by.ask(system(set.language), prompt);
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
