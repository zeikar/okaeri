import { describe, expect, it } from "vitest";

import type { LLMConfig } from "../src/app/api/llm-config";
import { readJudge } from "./judge";

const HER: LLMConfig = {
  apiKey: "sk-her",
  model: "gpt-her",
  timeoutMs: 30_000,
  contextTokens: 128_000,
};

describe("readJudge", () => {
  it("is her own model when nothing is set", () => {
    expect(readJudge(HER, {}).name).toBe("gpt-her");
  });

  it("is the Claude Code CLI, sonnet unless a model is named", () => {
    expect(readJudge(HER, { OKAERI_EVAL_JUDGE: "claude" }).name).toBe(
      "claude sonnet",
    );
    expect(
      readJudge(HER, {
        OKAERI_EVAL_JUDGE: "claude",
        OKAERI_EVAL_JUDGE_MODEL: "opus",
      }).name,
    ).toBe("claude opus");
  });

  it("is any OpenAI-compatible server given its address and model", () => {
    const judge = readJudge(HER, {
      OKAERI_EVAL_JUDGE_BASE_URL: "https://api.anthropic.com/v1/",
      OKAERI_EVAL_JUDGE_MODEL: "claude-sonnet-5-5",
      OKAERI_EVAL_JUDGE_API_KEY: "key",
    });
    expect(judge.name).toBe("claude-sonnet-5-5");
    expect(judge.local).toBe(false);
    expect(
      readJudge(HER, {
        OKAERI_EVAL_JUDGE_BASE_URL: "http://127.0.0.1:11434/v1",
        OKAERI_EVAL_JUDGE_MODEL: "qwen",
      }).local,
    ).toBe(true);
  });

  it("refuses a half-set or unknown judge rather than grading with her", () => {
    expect(() => readJudge(HER, { OKAERI_EVAL_JUDGE: "gemini" })).toThrow(
      /must be "claude"/,
    );
    expect(() =>
      readJudge(HER, { OKAERI_EVAL_JUDGE_BASE_URL: "http://x/v1" }),
    ).toThrow(/OKAERI_EVAL_JUDGE_MODEL is required/);
    expect(() => readJudge(HER, { OKAERI_EVAL_JUDGE_MODEL: "m" })).toThrow(
      /is set but/,
    );
    expect(() => readJudge(HER, { OKAERI_EVAL_JUDGE_API_KEY: "k" })).toThrow(
      /is set but/,
    );
    expect(() =>
      readJudge(HER, {
        OKAERI_EVAL_JUDGE: "claude",
        OKAERI_EVAL_JUDGE_BASE_URL: "http://x/v1",
      }),
    ).toThrow(/takes no/);
  });
});
