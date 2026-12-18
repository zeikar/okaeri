import { describe, expect, it } from "vitest";
import { estimateTokens } from "./tokens";

describe("estimateTokens", () => {
  it("is 0 for an empty string", () => {
    expect(estimateTokens("")).toBe(0);
  });

  it("counts Latin text as four characters to a token", () => {
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });

  it("counts each Korean or Japanese character as a token", () => {
    expect(estimateTokens("안녕하세요")).toBe(5);
    expect(estimateTokens("おかえり")).toBe(4);
    expect(estimateTokens("カタカナ")).toBe(4);
    expect(estimateTokens("漢字")).toBe(2);
  });

  it("adds the two up in mixed text", () => {
    // 4 Hangul, and 14 other characters: "I like ", " ", " a lot"
    expect(estimateTokens("I like 커피랑 차 a lot")).toBe(
      4 + Math.ceil(14 / 4),
    );
  });
});
