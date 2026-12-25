import { describe, expect, it } from "vitest";

import {
  decideBack as decideBackIn,
  decideEntry as decideEntryIn,
  decideSilence as decideSilenceIn,
  FRESH_THREAD_MS,
  JUST_HERE_MS,
  LONG_AWAY_MS,
  MAX_UNANSWERED,
  pickThread,
  SILENCE_MS,
  VERY_LONG_AWAY_MS,
  type BackView,
  type EntryView,
  type SilenceView,
} from "./speak-policy";
import { EN } from "./wording";

const { cues } = EN;
const decideEntry = (view: EntryView) => decideEntryIn(view, cues);
const decideBack = (view: BackView) => decideBackIn(view, cues);
const decideSilence = (view: SilenceView) => decideSilenceIn(view, cues);

const NOW = 1_000_000_000;
const DAY = 24 * 60 * 60_000;
const view = (over: Partial<EntryView> = {}): EntryView => ({
  now: NOW,
  today: "2026-12-18",
  speakFirst: true,
  lastSeenAt: NOW - 3 * DAY,
  lastEntryAt: null,
  lastLineAt: null,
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
      cue: cues.firstMeeting,
      threadId: null,
    });
  });

  it("welcomes back, raising a thread when there is one", () => {
    expect(decideEntry(view())).toEqual({
      kind: "greet",
      cue: cues.return,
      threadId: null,
    });
    expect(
      decideEntry(
        view({
          threads: [{ id: "t", eventDate: null, openedAt: 1 }],
        }),
      ),
    ).toEqual({ kind: "greet", cue: cues.returnWithThread, threadId: "t" });
  });

  it("has her say they were away a while, or a long while, when they were", () => {
    const cue = (over: Partial<EntryView>) => decideEntry(view(over));
    expect(cue({ lastSeenAt: NOW - LONG_AWAY_MS + 1 })).toMatchObject({
      cue: cues.return,
    });
    expect(cue({ lastSeenAt: NOW - LONG_AWAY_MS })).toMatchObject({
      cue: cues.longAway + cues.return,
    });
    expect(
      cue({
        lastSeenAt: NOW - VERY_LONG_AWAY_MS,
        threads: [{ id: "t", eventDate: null, openedAt: 1 }],
      }),
    ).toMatchObject({ cue: cues.veryLongAway + cues.returnWithThread });
  });

  it("doesn't say so again to a tab come back to later in that visit", () => {
    expect(
      decideEntry(
        view({
          lastSeenAt: NOW - VERY_LONG_AWAY_MS,
          lastEntryAt: NOW - 40 * 60_000,
          lastLineAt: NOW - 35 * 60_000,
        }),
      ),
    ).toMatchObject({ cue: cues.return });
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

describe("decideEntry: a tab come back to", () => {
  it("counts this visit's last line as contact", () => {
    expect(decideEntry(view({ lastLineAt: NOW - 60_000 }))).toMatchObject({
      kind: "quiet",
      reason: "just-here",
    });
  });

  it("isn't a first meeting once they have talked this visit", () => {
    expect(
      decideEntry(view({ lastSeenAt: null, lastLineAt: NOW - JUST_HERE_MS })),
    ).toEqual({ kind: "greet", cue: cues.return, threadId: null });
  });
});

describe("decideBack", () => {
  const back = (over: Partial<BackView> = {}): BackView => ({
    ...view({ lastLineAt: NOW - 4 * 60_000 }),
    unanswered: 0,
    closing: false,
    ...over,
  });

  it("notices a short step away, soon after their last words", () => {
    expect(decideBack(back())).toEqual({ kind: "notice", cue: cues.back });
  });

  it("welcomes them back as at an entry after a longer one", () => {
    expect(decideBack(back({ lastLineAt: NOW - JUST_HERE_MS }))).toEqual({
      kind: "greet",
      cue: cues.return,
      threadId: null,
    });
  });

  it.each<[Partial<BackView>, string]>([
    [{ speakFirst: false }, "off"],
    [{ speakFirst: false, lastLineAt: NOW - JUST_HERE_MS }, "off"],
    [{ unanswered: MAX_UNANSWERED }, "unanswered"],
    [{ closing: true }, "closing"],
  ])("stays quiet for %j", (over, reason) => {
    expect(decideBack(back(over))).toEqual({ kind: "quiet", reason });
  });
});

describe("decideSilence", () => {
  const silence = (over: Partial<SilenceView> = {}): SilenceView => ({
    now: NOW,
    speakFirst: true,
    lastActivityAt: NOW - SILENCE_MS,
    unanswered: 0,
    closing: false,
    ...over,
  });

  it("makes one remark after the silence", () => {
    expect(decideSilence(silence())).toEqual({
      kind: "remark",
      cue: cues.silence,
    });
  });

  it.each<[Partial<SilenceView>, string]>([
    [{ speakFirst: false }, "off"],
    [{ lastActivityAt: NOW - SILENCE_MS + 1 }, "too-soon"],
    [{ unanswered: MAX_UNANSWERED }, "unanswered"],
    [{ closing: true }, "closing"],
  ])("stays quiet for %j", (over, reason) => {
    expect(decideSilence(silence(over))).toEqual({ kind: "quiet", reason });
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
