import { describe, expect, it } from "vitest";

import { EN, KO, wordingFor } from "./wording";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("wordingFor", () => {
  it("is Korean for a Korean tag and English for any other", () => {
    expect(["ko", "ko-KR", "KO"].map(wordingFor)).toEqual([KO, KO, KO]);
    expect(["en", "ja", "kok"].map(wordingFor)).toEqual([EN, EN, EN]);
  });
});

describe.each([
  ["English", EN],
  ["Korean", KO],
])("the %s wording", (_, wording) => {
  it("has cues that can't be taken for one another", () => {
    // The server knows a cue by how the message ends (speaking-first.ts).
    const cues = Object.values(wording.cues);
    for (const cue of cues) {
      expect(cues.filter((other) => other.endsWith(cue))).toEqual([cue]);
    }
  });

  it("names the thread's heading in the cue that asks about it", () => {
    const heading = wording.bringUp.split(" (")[0];
    expect(wording.cues.returnWithThread).toContain(`"${heading}"`);
  });
});

describe("how long ago the last conversation ended", () => {
  it.each([
    [20_000, "just now", "방금 전"],
    [30_000, "a minute ago", "1분 전"],
    [5 * MINUTE, "5 minutes ago", "5분 전"],
    [HOUR, "an hour ago", "1시간 전"],
    [90 * MINUTE, "2 hours ago", "2시간 전"],
    [30 * HOUR, "30 hours ago", "30시간 전"],
    [72 * HOUR, "3 days ago", "3일 전"],
  ])("%i ms → %s, %s", (ms, en, ko) => {
    expect(EN.lastEnded(ms, "T")).toBe(
      `Your previous conversation ended ${en} (T).`,
    );
    expect(KO.lastEnded(ms, "T")).toBe(`지난 대화는 ${ko}에 끝났다 (T).`);
  });
});

it("says the weather, rounded", () => {
  const weather = {
    sky: "rain" as const,
    temperatureC: -1.4,
    sunrise: 0,
    sunset: 0,
  };
  expect(EN.weather(weather)).toMatch(
    /^The current weather where they are: raining, -1°C\./,
  );
  expect(KO.weather(weather)).toMatch(/현재 날씨: 비, -1°C\./);
});
