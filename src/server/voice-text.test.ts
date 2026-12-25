import { describe, expect, it } from "vitest";

import { speechPieces, textIds, voiceLanguage } from "./voice-text";

describe("voiceLanguage", () => {
  it.each([
    ["ko", "ko"],
    ["en-US", "en"],
    ["zh", "na"],
  ])("%s → %s", (tag, expected) => {
    expect(voiceLanguage(tag)).toBe(expected);
  });
});

describe("speechPieces", () => {
  it("keeps a short line whole", () => {
    expect(speechPieces("왔네. 면접은 어땠어?", "ko")).toEqual([
      "왔네. 면접은 어땠어?",
    ]);
  });

  it("cuts a long line between sentences, sooner in Korean", () => {
    const line = `${"가".repeat(30)}. ${"나".repeat(25)}! ${"다".repeat(10)}.`;
    expect(speechPieces(line, "ko")).toEqual([
      `${"가".repeat(30)}.`,
      `${"나".repeat(25)}! ${"다".repeat(10)}.`,
    ]);
    expect(speechPieces(line, "en")).toHaveLength(1);
  });

  it("cuts a very long sentence after a comma, or else between words", () => {
    const words = Array(12).fill("가나다라마바사").join(" ");
    expect(speechPieces(`${words}.`, "ko")).toEqual([
      `${Array(10).fill("가나다라마바사").join(" ")}.`,
      "가나다라마바사 가나다라마바사.",
    ]);
    expect(speechPieces(words.replace("사 가", "사, 가"), "ko")).toHaveLength(
      2,
    );
    const late = `${"가".repeat(60)}, ${"나 ".repeat(20)}`;
    expect(speechPieces(late, "ko")[0]).toBe(`${"가".repeat(60)},`);
    const price = `${"가".repeat(50)}, ${"나".repeat(20)} 1,250,000원이라서`;
    expect(speechPieces(price, "ko")[0]).toBe(`${"가".repeat(50)},`);
    expect(speechPieces("가".repeat(200), "ko")).toHaveLength(3);
  });

  it.each([
    ["Hey 👋🏽 you ❤️ 🇰🇷", "Hey you."],
    ["It's 24°C — “fine”", 'It\'s 24°C - "fine"'],
    ["**bold** a/b me@home", "bold a b me at home."],
    ["하나\n둘", "하나. 둘."],
  ])("cleans %j", (line, expected) => {
    expect(speechPieces(line, "en").join(" ")).toBe(expected);
  });

  it("has nothing to say for a line without words", () => {
    expect(speechPieces("... 😊 ♪", "en")).toEqual([]);
  });
});

it("gives the model its ids, without what it doesn't know", () => {
  const indexer: number[] = [];
  for (const [i, unit] of [..."<ko>/가".normalize("NFKD")].entries()) {
    indexer[unit.charCodeAt(0)] = i;
  }
  indexer["♪".charCodeAt(0)] = -1;
  // <ko>, the two letters 가 is made of, </ko>.
  expect(textIds("가♪가", "ko", indexer)).toEqual([
    0, 1, 2, 3, 5, 6, 5, 6, 0, 4, 1, 2, 3,
  ]);
});
