import { describe, expect, it } from "vitest";

import { FIRST_MEETING_CUE, RETURN_CUE, RETURN_WITH_THREAD_CUE } from "./cues";
import {
  decideEntry,
  FRESH_THREAD_MS,
  JUST_HERE_MS,
  pickThread,
  type EntryView,
} from "./speak-policy";

const NOW = 1_000_000_000;
const DAY = 24 * 60 * 60_000;
const view = (over: Partial<EntryView> = {}): EntryView => ({
  now: NOW,
  today: "2026-12-18",
  speakFirst: true,
  lastSeenAt: NOW - 3 * DAY,
  lastEntryAt: null,
  threads: [],
  ...over,
});

describe("decideEntry", () => {
  it("stays quiet with the setting off, even on a first meeting", () => {
    expect(decideEntry(view({ speakFirst: false, lastSeenAt: null }))).toEqual({
      kind: "quiet",
      reason: "off",
    });
  });

  it("greets a first meeting", () => {
    expect(decideEntry(view({ lastSeenAt: null }))).toEqual({
      kind: "greet",
      cue: FIRST_MEETING_CUE,
      threadId: null,
    });
  });

  it("welcomes back, raising a thread when there is one", () => {
    expect(decideEntry(view())).toEqual({
      kind: "greet",
      cue: RETURN_CUE,
      threadId: null,
    });
    expect(
      decideEntry(
        view({
          threads: [{ id: "t", eventDate: null, openedAt: 1 }],
        }),
      ),
    ).toEqual({ kind: "greet", cue: RETURN_WITH_THREAD_CUE, threadId: "t" });
  });

  it("stays quiet right after a conversation, or a greeting nobody answered", () => {
    expect(
      decideEntry(view({ lastSeenAt: NOW - JUST_HERE_MS + 1 })),
    ).toMatchObject({
      kind: "quiet",
      reason: "just-here",
    });
    expect(
      decideEntry(view({ lastSeenAt: null, lastEntryAt: NOW - 60_000 })),
    ).toMatchObject({ kind: "quiet", reason: "just-here" });
    expect(
      decideEntry(view({ lastEntryAt: NOW - JUST_HERE_MS })),
    ).toMatchObject({
      kind: "greet",
    });
  });
});

describe("pickThread", () => {
  const TODAY = "2026-12-18";
  const t = (id: string, eventDate: string | null, openedAt = 1) => ({
    id,
    eventDate,
    openedAt,
  });

  it("asks first about a day that has passed, the latest one", () => {
    expect(
      pickThread(
        [
          t("later", "2026-12-25"),
          t("undated", null, 9),
          t("old", "2026-12-10"),
          t("yesterday", "2026-12-17"),
          t("today", TODAY),
        ],
        TODAY,
        NOW,
      )?.id,
    ).toBe("yesterday");
  });

  it("then the newest without a day", () => {
    expect(pickThread([t("a", null, 1), t("b", null, 2)], TODAY, NOW)?.id).toBe(
      "b",
    );
  });

  it("not one just talked about", () => {
    expect(
      pickThread(
        [t("a", null, 1), t("fresh", null, NOW - FRESH_THREAD_MS + 1)],
        TODAY,
        NOW,
      )?.id,
    ).toBe("a");
    expect(
      pickThread(
        [t("past-fresh", "2026-12-17", NOW - FRESH_THREAD_MS + 1)],
        TODAY,
        NOW,
      ),
    ).toBeUndefined();
  });

  it("doesn't ask about a day that is today or still ahead", () => {
    expect(pickThread([t("near", "2026-12-20")], TODAY, NOW)).toBeUndefined();
    expect(pickThread([t("today", TODAY)], TODAY, NOW)).toBeUndefined();
    expect(pickThread([], TODAY, NOW)).toBeUndefined();
  });
});
