import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_FAILURES } from "../conversation/session-closer";
import { createApp, type App } from "./app";
import {
  addItem,
  deleteConversation,
  deleteItem,
  deleteRequest,
  deleteSummary,
  deleteThread,
  OpenSessionError,
  readMemory,
  retrySession,
  setSpeakFirst,
} from "./memory-screen";

const NOW = new Date(2026, 11, 18, 20, 0).getTime();
const HOUR = 60 * 60_000;

let app: App;

const noTimers = { setTimeout: () => 0, clearTimeout: () => {} };

function addSession(
  id: string,
  {
    startedAt = NOW - 5 * HOUR,
    ended = true,
    done = false,
    failures = 0,
    summary = null as string | null,
    lines = 2,
    user = "local",
  } = {},
) {
  app.db
    .prepare(
      `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at,
                             ended_at, summary, memory_done_at, memory_failures)
       VALUES (?, ?, '${app.scope.characterId}', ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      user,
      startedAt,
      startedAt,
      ended ? startedAt + 60_000 : null,
      summary,
      done ? startedAt + 120_000 : null,
      failures,
    );
  for (let i = 0; i < lines; i++) {
    app.db
      .prepare(
        "INSERT INTO turns (id, session_id, role, text, at) VALUES (?, ?, 'user', 'hi', ?)",
      )
      .run(`${id}-${i}`, id, startedAt + i);
  }
}

function addThread(
  id: string,
  expiresAt = NOW + HOUR,
  closedAt: number | null = null,
) {
  app.db
    .prepare(
      `INSERT INTO threads (id, user_id, character_id, text, event_date, expires_at, created_at, closed_at)
       VALUES (?, 'local', '${app.scope.characterId}', ?, '2026-12-17', ?, ?, ?)`,
    )
    .run(id, `thread ${id}`, expiresAt, NOW - HOUR, closedAt);
}

function addRequest(id: string, withdrawnAt: number | null = null) {
  app.db
    .prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, created_at, withdrawn_at)
       VALUES (?, 'local', '${app.scope.characterId}', ?, ?, ?)`,
    )
    .run(id, `request ${id}`, NOW - HOUR, withdrawnAt);
}

beforeEach(() => {
  app = createApp({
    databasePath: ":memory:",
    now: () => NOW,
    timers: noTimers,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  app.db.close();
});

describe("the memory screen", () => {
  it("lists what she has, newest first, and each session's state", async () => {
    await addItem(app, "고양이 모카를 키운다");
    addThread("open");
    addThread("expired", NOW - 1);
    addThread("closed", NOW + HOUR, NOW - 1);
    addRequest("active");
    addRequest("withdrawn", NOW - 1);
    addSession("done", { startedAt: NOW - 9 * HOUR, done: true, summary: "S" });
    addSession("stuck", { startedAt: NOW - 8 * HOUR, failures: MAX_FAILURES });
    addSession("closing", { startedAt: NOW - 7 * HOUR });
    addSession("open", { startedAt: NOW - HOUR, ended: false, lines: 1 });
    addSession("theirs", { user: "someone else" });

    const memory = await readMemory(app);
    expect(memory.items.map((i) => i.text)).toEqual(["고양이 모카를 키운다"]);
    expect(memory.threads).toEqual([
      { id: "open", text: "thread open", date: "2026-12-17" },
    ]);
    expect(memory.requests).toEqual([{ id: "active", text: "request active" }]);
    expect(
      memory.sessions.map(({ id, status, lines, summary }) => ({
        id,
        status,
        lines,
        summary,
      })),
    ).toEqual([
      { id: "open", status: "open", lines: 1, summary: null },
      { id: "closing", status: "closing", lines: 2, summary: null },
      { id: "stuck", status: "stuck", lines: 2, summary: null },
      { id: "done", status: "done", lines: 2, summary: "S" },
    ]);
    expect(memory.speakFirst).toEqual({ on: true, lockedOff: false });
  });

  it("deletes an item, a thread, a request and a summary, only of this scope", async () => {
    await addItem(app, "x");
    addThread("t");
    addRequest("r");
    addSession("s", { done: true, summary: "S" });
    addSession("theirs", { user: "someone else", summary: "T" });
    const [item] = (await readMemory(app)).items;

    await deleteItem(app, item!.id);
    deleteThread(app, "t");
    deleteRequest(app, "r");
    deleteSummary(app, "s");
    deleteSummary(app, "theirs");

    const memory = await readMemory(app);
    expect(memory.items).toEqual([]);
    expect(memory.threads).toEqual([]);
    expect(memory.requests).toEqual([]);
    expect(memory.sessions[0]).toMatchObject({ summary: null, lines: 2 });
    expect(
      app.db.prepare("SELECT summary FROM sessions WHERE id = 'theirs'").get(),
    ).toEqual({ summary: "T" });
  });

  it("deletes a closed conversation's lines and ends its memory step", async () => {
    const forget = vi.spyOn(app.closer, "forget");
    addSession("s", { summary: "S" });
    await deleteConversation(app, "s");
    expect(forget).toHaveBeenCalledWith("s");
    const [session] = (await readMemory(app)).sessions;
    // Its summary stays until it is deleted too (docs/design.md 4.5).
    expect(session).toMatchObject({ status: "done", lines: 0, summary: "S" });
  });

  it("keeps a deleted conversation's lines out of her prompt, even mid-visit", async () => {
    vi.spyOn(app.closer, "forget").mockResolvedValue();
    app.conversations.entered(); // the visit starts at NOW
    addSession("a", { startedAt: NOW + HOUR, lines: 2 }); // not summarized
    addSession("b", { startedAt: NOW + 2 * HOUR, lines: 3 });
    addSession("c", { startedAt: NOW + 3 * HOUR, ended: false, lines: 1 });
    expect(app.conversations.liveLineCount()).toBe(6);
    await deleteConversation(app, "b");
    // The browser's history still holds a, b, c: only c's line, the latest,
    // is sent; a's wait for its summary.
    expect(app.conversations.liveLineCount()).toBe(1);
  });

  it("won't delete the conversation going on", async () => {
    addSession("open", { ended: false });
    await expect(deleteConversation(app, "open")).rejects.toBeInstanceOf(
      OpenSessionError,
    );
    expect((await readMemory(app)).sessions[0]).toMatchObject({ lines: 2 });
  });

  it("retries a stuck session with its failures forgotten, and nothing else", async () => {
    const close = vi.spyOn(app.closer, "close").mockResolvedValue();
    addSession("stuck", { failures: MAX_FAILURES });
    addSession("done", { done: true });
    retrySession(app, "stuck");
    retrySession(app, "done");
    expect(close).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledWith("stuck");
    const { sessions } = await readMemory(app);
    expect(sessions.find((s) => s.id === "stuck")).toMatchObject({
      status: "closing",
    });
  });

  it("keeps her from speaking first once turned off, and the setting can lock it off", async () => {
    // A first meeting: she greets.
    expect(await app.speaking.enter()).not.toBeNull();

    const quiet = createApp({
      databasePath: ":memory:",
      now: () => NOW,
      timers: noTimers,
    });
    setSpeakFirst(quiet, false);
    expect((await readMemory(quiet)).speakFirst).toEqual({
      on: false,
      lockedOff: false,
    });
    expect(await quiet.speaking.enter()).toBeNull();
    setSpeakFirst(quiet, true);
    vi.stubEnv("OKAERI_SPEAK_FIRST", "off");
    expect((await readMemory(quiet)).speakFirst).toEqual({
      on: true,
      lockedOff: true,
    });
    expect(await quiet.speaking.enter()).toBeNull();
    quiet.db.close();
  });
});
