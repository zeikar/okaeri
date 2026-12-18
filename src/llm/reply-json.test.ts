import { describe, expect, it } from "vitest";

import { jsonValues } from "./reply-json";

const values = (text: string) => [...jsonValues(text)];

describe("jsonValues: quotes a model didn't escape", () => {
  it("reads a string that quotes a word, and leaves valid JSON as it is", () => {
    expect(values('{"s": "he said "hi" twice"}')).toEqual([
      { s: 'he said "hi" twice' },
    ]);
    expect(values('{"a": "x \\"y\\" \\\\", "b": ["c", "d"]}')).toEqual([
      { a: 'x "y" \\', b: ["c", "d"] },
    ]);
  });

  it("reads an unpaired quote, and finds the JSON after prose", () => {
    expect(
      values(
        'Sure! {"items": [{"text": "is 5\'11" tall"}, {"text": "ok"}]} Hope that helps "a lot".',
      ),
    ).toEqual([{ items: [{ text: "is 5'11\" tall" }, { text: "ok" }] }]);
  });

  it("reads a quoted word followed by a comma, but not one that ends a list item", () => {
    expect(
      values('{"s": "calls the dog "Max", short for Maximilian"}'),
    ).toEqual([{ s: 'calls the dog "Max", short for Maximilian' }]);
    expect(values('{"s": ["Max", "Rex"]}')).toEqual([{ s: ["Max", "Rex"] }]);
    expect(values('{"s": "calls him "Max", then left", "n": 1}')).toEqual([
      { s: 'calls him "Max", then left', n: 1 },
    ]);
    expect(values('{"s": "named "Max", 3 years old"}')).toEqual([
      { s: 'named "Max", 3 years old' },
    ]);
    expect(values('{"a": "x", "b": [1, true, null, -2.5e3]}')).toEqual([
      { a: "x", b: [1, true, null, -2500] },
    ]);
  });

  it("reads Korean quoted words", () => {
    expect(values('{"s": "사용자는 "보스"라고 불러 달라고 했다"}')).toEqual([
      { s: '사용자는 "보스"라고 불러 달라고 했다' },
    ]);
  });

  it("moves past what it can't repair and still finds the JSON after it", () => {
    expect(values('{"s": "broken "x", "y" mess"} then {"ok": true}')).toEqual([
      { ok: true },
    ]);
  });
});
