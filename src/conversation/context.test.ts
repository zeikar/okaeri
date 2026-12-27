import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "../db/sqlite";
import { InMemoryMemory } from "../memory/in-memory-memory";
import { estimateTokens } from "../memory/tokens";
import { buildContext, contextBudgets } from "./context";
import { EN } from "./wording";

const SCOPE = { userId: "local", characterId: "okaeri" };
const NOW = new Date(2026, 11, 18, 14, 5).getTime();
const DAY = 24 * 60 * 60_000;
const BUDGETS = contextBudgets(8_192);

let db: DatabaseSync;
let memory: InMemoryMemory;

/** Both parts, for what she is told; placement is tested on its own. */
async function context(now = NOW) {
  const built = await buildContext(
    { db, scope: SCOPE, memory, wording: EN, now },
    BUDGETS,
  );
  return `${built.text}\n\n${built.situation}`;
}

beforeEach(() => {
  db = openDatabase(":memory:");
  memory = new InMemoryMemory();
});

describe("buildContext", () => {
  it("says the time, and that they haven't talked before", async () => {
    const text = await context();
    expect(text).toContain("The user's local time: 2026-12-18 Fri 14:05.");
    expect(text).toContain("You have not talked with them before");
    expect(text).not.toContain("What you remember");
    expect(text).not.toContain("late for them");
  });

  it("tells her the weather in the situation, when it is known", async () => {
    expect(await context()).not.toContain("weather");
    const built = await buildContext(
      {
        db,
        scope: SCOPE,
        memory,
        wording: EN,
        now: NOW,
        weather: {
          sky: "snow",
          temperatureC: -2.4,
          sunrise: 460,
          sunset: 1036,
        },
      },
      BUDGETS,
    );
    expect(built.situation).toContain(
      "The current weather where they are: snowing, -2°C.",
    );
    expect(built.text).not.toContain("weather");
  });

  it("says the talk has begun only once it has", async () => {
    const built = (underway: boolean) =>
      buildContext(
        { db, scope: SCOPE, memory, wording: EN, now: NOW, underway },
        BUDGETS,
      );
    expect((await built(true)).situation).toContain(EN.underway);
    expect((await built(false)).situation).not.toContain(EN.underway);
  });

  it("notes when it is late for them", async () => {
    expect(await context(new Date(2026, 11, 18, 23, 30).getTime())).toContain(
      "late for them",
    );
  });

  it("notes that they are still up past midnight", async () => {
    expect(await context(new Date(2026, 11, 18, 3, 10).getTime())).toContain(
      "still up",
    );
  });

  it("doesn't take an early riser for one", async () => {
    const text = await context(new Date(2026, 11, 18, 5, 30).getTime());
    expect(text).toContain("late for them");
    expect(text).not.toContain("still up");
  });

  it("says how long since the last conversation ended", async () => {
    db.prepare(
      "INSERT INTO relationship (user_id, character_id, last_seen_at, session_count) VALUES (?, ?, ?, 1)",
    ).run(SCOPE.userId, SCOPE.characterId, NOW - 3 * DAY);
    expect(await context()).toContain(
      "Your previous conversation ended 3 days ago (2026-12-15 Tue 14:05).",
    );
  });

  it("lists notes, summaries oldest first, open threads and requests", async () => {
    await memory.add(SCOPE, "금요일에\n면접이 있다");
    const session = db.prepare(
      `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at, ended_at, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    session.run(
      "a",
      SCOPE.userId,
      SCOPE.characterId,
      NOW - 2 * DAY,
      NOW - 2 * DAY,
      NOW - 2 * DAY,
      "older talk",
    );
    session.run(
      "b",
      SCOPE.userId,
      SCOPE.characterId,
      NOW - DAY,
      NOW - DAY,
      NOW - DAY,
      "newer talk",
    );
    const thread = db.prepare(
      `INSERT INTO threads (id, user_id, character_id, text, event_date, expires_at, created_at, closed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    thread.run(
      "t1",
      SCOPE.userId,
      SCOPE.characterId,
      "금요일 면접",
      "2026-12-18",
      NOW + DAY,
      1,
      null,
    );
    thread.run(
      "t2",
      SCOPE.userId,
      SCOPE.characterId,
      "closed one",
      null,
      NOW + DAY,
      1,
      5,
    );
    thread.run(
      "t3",
      SCOPE.userId,
      SCOPE.characterId,
      "expired one",
      null,
      NOW - 1,
      1,
      null,
    );
    db.prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, created_at, withdrawn_at)
       VALUES ('r1', ?, ?, '나를 보스라고 불러', 1, NULL), ('r2', ?, ?, 'taken back', 1, 2)`,
    ).run(SCOPE.userId, SCOPE.characterId, SCOPE.userId, SCOPE.characterId);

    const text = await context();
    expect(text).toContain("금요일에 면접이 있다");
    expect(text.indexOf("older talk")).toBeLessThan(text.indexOf("newer talk"));
    expect(text).toContain("- 금요일 면접 (on 2026-12-18)");
    expect(text).not.toContain("closed one");
    expect(text).not.toContain("expired one");
    expect(text).toContain('- "나를 보스라고 불러"');
    expect(text).not.toContain("taken back");
  });

  it("keeps each part within its budget", async () => {
    const session = db.prepare(
      `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at, ended_at, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (let i = 0; i < 50; i++) {
      session.run(
        `s${i}`,
        SCOPE.userId,
        SCOPE.characterId,
        i,
        i,
        i,
        "가".repeat(200),
      );
    }
    const text = await context();
    const shown = text
      .split("\n")
      .filter((line) => line.includes("가".repeat(200)));
    expect(shown.length * 208).toBeLessThanOrEqual(BUDGETS.summaryTokens);
    expect(shown.length).toBeGreaterThan(0);
  });
});

describe("buildContext: an item too big for its part", () => {
  it("cuts a long one to half its part, and still shows the short ones after it", async () => {
    const session = db.prepare(
      `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at, ended_at, summary)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    session.run("old", SCOPE.userId, SCOPE.characterId, 1, 1, 1, "short talk");
    session.run(
      "new",
      SCOPE.userId,
      SCOPE.characterId,
      2,
      2,
      2,
      "가".repeat(2_000),
    );
    const request = db.prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    request.run("a", SCOPE.userId, SCOPE.characterId, "반말로 해", 1);
    request.run("b", SCOPE.userId, SCOPE.characterId, "나".repeat(30), 2);
    request.run("c", SCOPE.userId, SCOPE.characterId, "다".repeat(1_000), 3);
    request.run("d", SCOPE.userId, SCOPE.characterId, "영어로 말하지 마", 0);

    const small = contextBudgets(4_096);
    const { text } = await buildContext(
      { db, scope: SCOPE, memory, wording: EN, now: NOW },
      small,
    );
    const summary = text.split("\n").find((line) => line.includes("가가"))!;
    expect(summary.endsWith("…")).toBe(true);
    expect(estimateTokens(summary)).toBeLessThanOrEqual(
      small.summaryTokens / 2,
    );
    expect(text).toContain("short talk");
    // A request is never cut: one too big is skipped, the rest still show.
    expect(text).not.toContain("다다");
    expect(text).toContain("반말로 해");
    expect(text).toContain('"영어로 말하지 마"');
  });
});

describe("buildContext: speaking first", () => {
  it("keeps what changes every line out of the stable part", async () => {
    await memory.add(SCOPE, "면접이 있다");
    db.prepare(
      "INSERT INTO relationship (user_id, character_id, last_seen_at, session_count) VALUES (?, ?, ?, 1)",
    ).run(SCOPE.userId, SCOPE.characterId, NOW - DAY);
    const a = await buildContext(
      { db, scope: SCOPE, memory, wording: EN, now: NOW },
      BUDGETS,
    );
    const b = await buildContext(
      { db, scope: SCOPE, memory, wording: EN, now: NOW + 5 * 60_000 },
      BUDGETS,
    );
    expect(a.text).toBe(b.text);
    expect(a.text).not.toContain("## Now");
    expect(a.situation).toContain("## Now");
    expect(a.situation).not.toBe(b.situation);
  });

  it("lists what she remembers oldest first, whatever its score", async () => {
    const fixed = {
      recall: async () => [
        { id: "b", text: "newer", createdAt: 2 },
        { id: "a", text: "older", createdAt: 1 },
      ],
    } as unknown as InMemoryMemory;
    const { text } = await buildContext(
      { db, scope: SCOPE, memory: fixed, wording: EN, now: NOW },
      BUDGETS,
    );
    expect(text.indexOf("older")).toBeLessThan(text.indexOf("newer"));
  });

  it("names the thread to raise in the situation, leaving the stable list as it was", async () => {
    const thread = db.prepare(
      `INSERT INTO threads (id, user_id, character_id, text, event_date, expires_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
    );
    thread.run("t1", SCOPE.userId, SCOPE.characterId, "면접", NOW + DAY, 1);
    thread.run("t2", SCOPE.userId, SCOPE.characterId, "이사", NOW + DAY, 2);
    const plain = await buildContext(
      { db, scope: SCOPE, memory, wording: EN, now: NOW },
      BUDGETS,
    );
    const { text, situation, raised } = await buildContext(
      { db, scope: SCOPE, memory, wording: EN, now: NOW, raiseThreadId: "t1" },
      BUDGETS,
    );
    expect(raised).toBe(true);
    expect(text).toBe(plain.text);
    expect(situation).toContain("Bring up now (something they mentioned");
    expect(situation).toContain("- 면접");
    expect(text).toContain("- 이사");
  });

  it("warns against a night passing when the gap is short", async () => {
    db.prepare(
      "INSERT INTO relationship (user_id, character_id, last_seen_at, session_count) VALUES (?, ?, ?, 1)",
    ).run(SCOPE.userId, SCOPE.characterId, NOW - 5 * 60_000);
    expect(await context()).toContain("don't talk as if a night");
    db.prepare("UPDATE relationship SET last_seen_at = ?").run(NOW - DAY);
    expect(await context()).not.toContain("don't talk as if a night");
  });
});

describe("contextBudgets", () => {
  it("caps each part for a big hosted context", () => {
    expect(contextBudgets(128_000)).toEqual({
      recallTokens: 1_500,
      summaryTokens: 1_200,
      threadTokens: 400,
      requestTokens: 500,
    });
  });
});
