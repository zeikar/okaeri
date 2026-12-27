import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";

import { openDatabase } from "../db/sqlite";
import { Conversations, type Timers } from "./conversations";

const SCOPE = { userId: "local", characterId: "okaeri" };
const MINUTE = 60_000;
const IDLE_MS = 30 * MINUTE;

/** Timers driven by hand, on the same fake clock as `now`. */
class FakeTimers implements Timers {
  private next = 1;
  private readonly pending = new Map<number, { at: number; run: () => void }>();
  constructor(private readonly clock: { now: number }) {}

  setTimeout(callback: () => void, ms: number): unknown {
    const handle = this.next++;
    this.pending.set(handle, { at: this.clock.now + ms, run: callback });
    return handle;
  }

  clearTimeout(handle: unknown): void {
    this.pending.delete(handle as number);
  }

  advance(ms: number): void {
    this.clock.now += ms;
    for (const [handle, timer] of [...this.pending]) {
      if (timer.at <= this.clock.now && this.pending.delete(handle)) {
        timer.run();
      }
    }
  }

  get size(): number {
    return this.pending.size;
  }
}

let db: DatabaseSync;
let clock: { now: number };
let timers: FakeTimers;
let closed: string[];
let ids: number;

function make(): Conversations {
  return new Conversations({
    db,
    scope: SCOPE,
    now: () => clock.now,
    timers,
    idleMs: IDLE_MS,
    newId: () => `id${++ids}`,
    onClosed: (sessionId) => closed.push(sessionId),
  });
}

function sessions() {
  return db
    .prepare(
      "SELECT id, started_at, last_user_at, ended_at FROM sessions ORDER BY started_at, rowid",
    )
    .all();
}

function turns(sessionId?: string) {
  const rows = db
    .prepare("SELECT session_id, role, text, at FROM turns ORDER BY at, rowid")
    .all() as { session_id: string; role: string; text: string; at: number }[];
  return rows
    .filter((row) => sessionId === undefined || row.session_id === sessionId)
    .map((row) => `${row.role}@${row.at}: ${row.text}`);
}

function relationship() {
  return db
    .prepare("SELECT last_seen_at, session_count FROM relationship")
    .get();
}

beforeEach(() => {
  db = openDatabase(":memory:");
  clock = { now: 1_000_000 };
  timers = new FakeTimers(clock);
  closed = [];
  ids = 0;
});

describe("Conversations: writing turns", () => {
  it("opens a session at a user line and writes her heard reply into it", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    clock.now += 2_000;
    talk.replyProduced({ id: "u1", type: "user" }, "welcome back");
    clock.now += 5_000;
    talk.settled("u1", true);

    expect(sessions()).toHaveLength(1);
    expect(turns()).toEqual([
      "user@1000000: hi",
      // At the time the reply was made, not when it finished playing.
      "assistant@1002000: welcome back",
    ]);
  });

  it("writes a user line once, however often its input repeats", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    talk.userLine("u1", "hi");
    expect(turns()).toEqual(["user@1000000: hi"]);
  });

  it("drops a reply that wasn't heard, and an unknown or repeated report", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    talk.replyProduced({ id: "u1", type: "user" }, "cut before playback");
    talk.settled("u1", false);
    talk.settled("u1", true);
    talk.settled("nobody", true);

    expect(turns()).toEqual(["user@1000000: hi"]);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM pending_replies").get(),
    ).toEqual({ n: 0 });
  });

  it("opens no session for a cue: her line waits until the user answers it", () => {
    const talk = make();
    talk.replyProduced({ id: "d1", type: "direction" }, "oh, you're back");
    talk.settled("d1", true);
    expect(sessions()).toHaveLength(0);

    clock.now += 10_000;
    talk.userLine("u1", "yeah, it went fine");
    expect(sessions()).toEqual([
      expect.objectContaining({ started_at: 1_000_000, ended_at: null }),
    ]);
    expect(turns()).toEqual([
      "assistant@1000000: oh, you're back",
      "user@1010000: yeah, it went fine",
    ]);
  });

  it("writes her remark into a session already open", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    clock.now += 5 * MINUTE;
    talk.replyProduced({ id: "e1", type: "event" }, "still there?");
    talk.settled("e1", true);
    expect(turns()).toEqual([
      "user@1000000: hi",
      `assistant@${1_000_000 + 5 * MINUTE}: still there?`,
    ]);
  });

  it("drops the lines nobody answered at the next entry", () => {
    const talk = make();
    talk.replyProduced({ id: "d1", type: "direction" }, "hello?");
    talk.settled("d1", true);
    talk.entered();
    talk.userLine("u1", "hi");
    expect(turns()).toEqual(["user@1000000: hi"]);
  });

  it("writes no reply whose session closed before it settled", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    talk.replyProduced({ id: "u1", type: "user" }, "hey");
    talk.left();
    talk.settled("u1", true);
    expect(turns()).toEqual(["user@1000000: hi"]);
  });
});

describe("Conversations: closing a session (step 1)", () => {
  it("ends it at its last turn and counts it", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    clock.now += 1_000;
    talk.replyProduced({ id: "u1", type: "user" }, "hey");
    clock.now += 60_000;
    talk.settled("u1", true);
    clock.now += 60_000;
    talk.left();

    expect(sessions()).toEqual([
      expect.objectContaining({ ended_at: 1_001_000 }),
    ]);
    expect(relationship()).toEqual({
      last_seen_at: 1_001_000,
      session_count: 1,
    });
    expect(closed).toEqual(["id1"]);
  });

  it("ends a session N minutes after its last user line, on a timer", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    timers.advance(20 * MINUTE);
    talk.userLine("u2", "still here");
    timers.advance(20 * MINUTE);
    expect(closed).toEqual([]);
    timers.advance(10 * MINUTE);
    expect(closed).toEqual(["id1"]);
    expect(timers.size).toBe(0);
  });

  it("ends an idle session lazily, so the next user line opens a new one", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    clock.now += IDLE_MS; // the timer never ran: the server was down
    talk.userLine("u2", "back");
    expect(sessions()).toEqual([
      expect.objectContaining({ ended_at: 1_000_000 }),
      expect.objectContaining({
        started_at: 1_000_000 + IDLE_MS,
        ended_at: null,
      }),
    ]);
  });

  it("re-arms the timer for a session a restarted server finds open", () => {
    make().userLine("u1", "hi");
    clock.now += 10 * MINUTE;
    const restarted = new FakeTimers(clock);
    timers = restarted;
    make();
    restarted.advance(20 * MINUTE);
    expect(closed).toEqual(["id1"]);
  });

  it("closes the session an earlier visit left open, at entry", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    clock.now += 3 * MINUTE;
    talk.entered();
    expect(closed).toEqual(["id1"]);
    expect(sessions()).toEqual([
      expect.objectContaining({ ended_at: 1_000_000 }),
    ]);
  });

  it("never moves lastSeenAt back when an older session closes late", () => {
    const talk = make();
    db.prepare(
      "INSERT INTO relationship (user_id, character_id, last_seen_at, session_count) VALUES (?, ?, ?, ?)",
    ).run(SCOPE.userId, SCOPE.characterId, 9_000_000, 4);
    talk.userLine("u1", "hi");
    talk.left();
    expect(relationship()).toEqual({
      last_seen_at: 9_000_000,
      session_count: 5,
    });
  });

  it("does nothing when no session is open", () => {
    const talk = make();
    talk.left();
    talk.entered();
    expect(closed).toEqual([]);
    expect(relationship()).toBeUndefined();
  });
});

describe("Conversations: the order things arrive in", () => {
  it("starts a session at a greeting the user answered before it settled", () => {
    const talk = make();
    talk.replyProduced({ id: "d1", type: "direction" }, "welcome back");
    clock.now += 3_000;
    talk.userLine("u1", "hi");
    talk.settled("d1", true);
    expect(sessions()).toEqual([
      expect.objectContaining({ started_at: 1_000_000 }),
    ]);
    expect(turns()).toEqual([
      "assistant@1000000: welcome back",
      "user@1003000: hi",
    ]);
  });

  it("drops the reply of a line whose session closed while the model ran", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    talk.left();
    talk.replyProduced({ id: "u1", type: "user" }, "hey");
    talk.settled("u1", true);
    expect(turns()).toEqual(["user@1000000: hi"]);
  });

  it("keeps held lines when the tab is left, until the next entry", () => {
    const talk = make();
    talk.replyProduced({ id: "d1", type: "direction" }, "hello?");
    talk.settled("d1", true);
    talk.left();
    talk.userLine("u1", "hi");
    expect(turns()).toEqual(["assistant@1000000: hello?", "user@1000000: hi"]);
  });
});

describe("Conversations: whether one is underway", () => {
  it("is from the answer to her greeting on, reported or not", () => {
    const talk = make();
    talk.entered();
    talk.replyProduced({ id: "d1", type: "direction" }, "hi there");
    talk.userLine("u1", "hi");
    expect(talk.underway()).toBe(true);
    talk.settled("d1", true);
    expect(talk.underway()).toBe(true);
  });

  it("isn't at a line that opens one, though the last is unsummarized", () => {
    const talk = make();
    talk.entered();
    talk.userLine("u1", "hi");
    expect(talk.underway()).toBe(false);
    talk.replyProduced({ id: "u1", type: "user" }, "hey");
    talk.settled("u1", true);
    clock.now += 6 * 60 * MINUTE;
    talk.userLine("u2", "hi again");
    expect(talk.underway()).toBe(false);
  });
});

describe("Conversations: the lines the browser still needs to send", () => {
  it("counts this visit's lines no summary covers yet", () => {
    const talk = make();
    talk.entered();
    talk.replyProduced({ id: "d1", type: "direction" }, "hi there");
    talk.settled("d1", true);
    // The held greeting; its cue is never in the browser's history.
    expect(talk.liveLineCount()).toBe(1);

    talk.userLine("u1", "hi");
    talk.replyProduced({ id: "u1", type: "user" }, "hey");
    expect(talk.liveLineCount()).toBe(3); // greeting, line, unreported reply
    talk.settled("u1", true);
    expect(talk.liveLineCount()).toBe(3);

    talk.left();
    expect(talk.liveLineCount()).toBe(3); // closed, its memory step not done
    db.prepare("UPDATE sessions SET memory_done_at = 1").run();
    expect(talk.liveLineCount()).toBe(0);
  });

  it("counts a remark in the middle of the visit as her line, not its cue", () => {
    const talk = make();
    talk.entered();
    talk.userLine("u1", "hi");
    talk.replyProduced({ id: "u1", type: "user" }, "hey");
    talk.settled("u1", true);
    talk.replyProduced({ id: "d1", type: "direction" }, "still there?");
    talk.settled("d1", true);
    talk.userLine("u2", "yes");
    // Browser: u1, hey, still there?, u2.
    expect(talk.liveLineCount()).toBe(4);
  });

  it("doesn't count an earlier visit's unfinished session", () => {
    const talk = make();
    talk.userLine("u1", "hi");
    talk.left();
    clock.now += MINUTE;
    talk.entered();
    expect(talk.liveLineCount()).toBe(0);
  });

  it("counts a summarized session that sits after one not yet summarized", () => {
    const talk = make();
    talk.entered();
    talk.userLine("a1", "first");
    clock.now += 31 * MINUTE;
    talk.closeIfIdle(); // A closes; its step fails, so it stays unsummarized
    talk.userLine("b1", "second");
    talk.userLine("b2", "third");
    clock.now += 31 * MINUTE;
    talk.closeIfIdle(); // B closes and is summarized
    db.prepare(
      "UPDATE sessions SET memory_done_at = 1 WHERE id = (SELECT session_id FROM turns WHERE input_id = 'b1')",
    ).run();
    talk.userLine("c1", "fourth");
    // A, B and C: keeping the latest four reaches back to A's line.
    expect(talk.liveLineCount()).toBe(4);
  });
});

describe("Conversations.settled: where her line went", () => {
  it("says session, held or nowhere", () => {
    const talk = make();
    talk.entered();
    talk.replyProduced({ id: "d1", type: "direction" }, "hi there");
    expect(talk.settled("d1", true)).toBe("held");
    talk.userLine("u1", "hi");
    talk.replyProduced({ id: "u1", type: "user" }, "hey");
    expect(talk.settled("u1", true)).toBe("session");
    talk.replyProduced({ id: "d2", type: "direction" }, "and");
    expect(talk.settled("d2", true)).toBe("session");
    talk.replyProduced({ id: "d3", type: "direction" }, "unheard");
    expect(talk.settled("d3", false)).toBeNull();
    expect(talk.settled("never", true)).toBeNull();
  });
});
