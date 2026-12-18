import type { LLMMessage } from "@charivo/core";
import { describe, expect, it } from "vitest";

import { assemblePrompt } from "./prompt";

const sys = (content: string): LLMMessage => ({ role: "system", content });
const user = (content: string): LLMMessage => ({ role: "user", content });
const her = (content: string): LLMMessage => ({ role: "assistant", content });

const base = {
  context: "## Now",
  situation: "",
  liveLines: 100,
  inputIsUserLine: true,
  budgetTokens: 10_000,
};

describe("assemblePrompt", () => {
  it("puts the situation just before the input, after the history", () => {
    expect(
      assemblePrompt([sys("p"), user("a"), her("b"), user("c")], {
        ...base,
        context: "memory",
        situation: "time",
      }),
    ).toEqual([
      sys("p\n\nmemory"),
      user("a"),
      her("b"),
      sys("time"),
      user("c"),
    ]);
  });

  it("adds the context after the browser's system message", () => {
    expect(
      assemblePrompt([sys("persona\n\nmarkers"), user("hi")], base),
    ).toEqual([sys("persona\n\nmarkers\n\n## Now"), user("hi")]);
  });

  it("keeps only the live lines of history, counting the user line", () => {
    const messages = [
      sys("p"),
      user("a"),
      her("b"),
      user("c"),
      her("d"),
      user("e"),
    ];
    expect(
      assemblePrompt(messages, { ...base, liveLines: 3 }).map((m) => m.content),
    ).toEqual(["p\n\n## Now", "c", "d", "e"]);
  });

  it("keeps the cue and the live lines before it", () => {
    const messages = [
      sys("p"),
      user("a"),
      her("b"),
      sys("[Stage direction] greet"),
    ];
    expect(
      assemblePrompt(messages, {
        ...base,
        liveLines: 1,
        inputIsUserLine: false,
      }).map((m) => m.content),
    ).toEqual(["p\n\n## Now", "b", "[Stage direction] greet"]);
    expect(
      assemblePrompt(messages, {
        ...base,
        liveLines: 0,
        inputIsUserLine: false,
      }).map((m) => m.content),
    ).toEqual(["p\n\n## Now", "[Stage direction] greet"]);
  });

  it("drops the oldest lines to fit the budget, never the input", () => {
    const messages = [
      sys("p"),
      user("x".repeat(400)),
      her("y".repeat(400)),
      user("z"),
    ];
    // System 4+4 (p, ## Now) ... each long line 100 + 4, the input 1 + 4.
    const kept = assemblePrompt(messages, { ...base, budgetTokens: 130 });
    expect(kept.map((m) => m.content.slice(0, 1))).toEqual(["p", "y", "z"]);
    const none = assemblePrompt(messages, { ...base, budgetTokens: 1 });
    expect(none.map((m) => m.content.slice(0, 1))).toEqual(["p", "z"]);
  });
});
