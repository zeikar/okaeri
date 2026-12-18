import { describe, expect, it } from "vitest";
import {
  checkCandidates,
  MAX_FACT_CHARS,
  type Candidate,
  type ExtractionInput,
} from "./extractor";

const input: ExtractionInput = {
  turns: [
    { id: "u1", role: "user", text: "I moved to Busan", at: 2_000 },
    { id: "a1", role: "assistant", text: "Oh, nice!", at: 2_100 },
  ],
  context: [{ id: "u0", role: "user", text: "I live in Seoul", at: 1_000 }],
  facts: [
    { id: "f-old", text: "Lives in Seoul", createdAt: 1_000 },
    { id: "f-new", text: "Likes tea", createdAt: 3_000 },
  ],
};

const add = (over: Partial<Candidate> = {}): Candidate =>
  ({
    action: "add",
    text: "Lives in Busan",
    importance: 0.6,
    sourceTurnId: "u1",
    ...over,
  }) as Candidate;

describe("checkCandidates", () => {
  it("keeps a candidate citing an unprocessed user turn, its text trimmed", () => {
    expect(
      checkCandidates([add({ text: "  Lives in Busan " })], input),
    ).toEqual([add()]);
  });

  it.each([
    ["a context-only turn", "u0"],
    ["her line", "a1"],
    ["an unknown turn", "u9"],
  ])("drops one citing %s", (_label, sourceTurnId) => {
    expect(checkCandidates([add({ sourceTurnId })], input)).toEqual([]);
  });

  it.each([
    ["empty text", { text: "   " }],
    ["text too long", { text: "x".repeat(MAX_FACT_CHARS + 1) }],
    ["importance above 1", { importance: 1.2 }],
    ["importance below 0", { importance: -0.1 }],
    ["importance NaN", { importance: Number.NaN }],
  ])("drops an add with %s", (_label, over) => {
    expect(checkCandidates([add(over as Partial<Candidate>)], input)).toEqual(
      [],
    );
  });

  it("keeps an update or retract of a shown fact older than its source", () => {
    const update: Candidate = {
      action: "update",
      targetId: "f-old",
      text: "Lives in Busan",
      importance: 0.6,
      sourceTurnId: "u1",
    };
    expect(checkCandidates([update], input)).toEqual([update]);
    const retract: Candidate = {
      action: "retract",
      targetId: "f-old",
      sourceTurnId: "u1",
    };
    expect(checkCandidates([retract], input)).toEqual([retract]);
  });

  it("drops an update or retract of a fact it wasn't shown", () => {
    expect(
      checkCandidates(
        [{ action: "retract", targetId: "f-hidden", sourceTurnId: "u1" }],
        input,
      ),
    ).toEqual([]);
  });

  it("drops one whose target is newer than its source turn", () => {
    expect(
      checkCandidates(
        [{ action: "retract", targetId: "f-new", sourceTurnId: "u1" }],
        input,
      ),
    ).toEqual([]);
  });

  it("lets only the first candidate claim a target", () => {
    const first: Candidate = {
      action: "retract",
      targetId: "f-old",
      sourceTurnId: "u1",
    };
    const second: Candidate = {
      action: "update",
      targetId: "f-old",
      text: "Lives in Daegu",
      importance: 0.5,
      sourceTurnId: "u1",
    };
    expect(checkCandidates([first, second], input)).toEqual([first]);
  });
});
