import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openDatabase } from "../db/sqlite";
import { Conversations, type Timers } from "./conversations";
import {
  BACK_CUE,
  RETURN_CUE,
  RETURN_WITH_THREAD_CUE,
  SILENCE_CUE,
} from "./cues";
import { InMemoryMemory } from "../memory/in-memory-memory";
import { MAX_UNANSWERED, SILENCE_MS } from "./speak-policy";
import { SessionCloser } from "./session-closer";
import { SpeakingFirst } from "./speaking-first";

const SCOPE = { userId: "local", characterId: "okaeri" };
const DAY = 24 * 60 * 60_000;
const NOW = new Date(2026, 11, 18, 14, 0).getTime();
const WAIT_MS = 10_000;

let db: DatabaseSync;
let clock: { now: number };
let timeouts: { at: number; run: () => void }[];
let speakFirst: boolean;
let closer: {
  busy: boolean;
  idle: () => Promise<void>;
  abortAll: ReturnType<typeof vi.fn>;
  retryPending: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  finish: () => void;
};

const timers: Timers = {
  setTimeout(callback, ms) {
    const timer = { at: clock.now + ms, run: callback };
    timeouts.push(timer);
    return timer;
  },
  clearTimeout(handle) {
    timeouts = timeouts.filter((t) => t !== handle);
  },
};

function fakeCloser() {
  let release = () => {};
  let idle = Promise.resolve();
  const fake = {
    busy: false,
    idle: () => idle,
    abortAll: vi.fn(async () => {
      fake.busy = false;
      release();
    }),
    retryPending: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    /** Starts a close that holds until `finish`. */
    start() {
      fake.busy = true;
      idle = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    finish() {
      fake.busy = false;
      release();
    },
  };
  return fake;
}

let conversations: Conversations;

function make() {
  conversations = new Conversations({
    db,
    scope: SCOPE,
    now: () => clock.now,
    timers,
    idleMs: 30 * 60_000,
  });
  return new SpeakingFirst({
    db,
    scope: SCOPE,
    now: () => clock.now,
    timers,
    conversations,
    closer: closer as unknown as SessionCloser,
    speakFirst: () => speakFirst,
    closeWaitMs: WAIT_MS,
  });
}

function seen(at: number) {
  db.prepare(
    `INSERT INTO relationship (user_id, character_id, last_seen_at, session_count)
     VALUES (?, ?, ?, 1)`,
  ).run(SCOPE.userId, SCOPE.characterId, at);
}

function thread(id: string, closedAt: number | null = null) {
  db.prepare(
    `INSERT INTO threads (id, user_id, character_id, text, event_date, expires_at, created_at, closed_at)
     VALUES (?, ?, ?, 'interview', NULL, ?, 1, ?)`,
  ).run(id, SCOPE.userId, SCOPE.characterId, NOW + DAY, closedAt);
}

function closedAt(id: string) {
  return (
    db.prepare("SELECT closed_at FROM threads WHERE id = ?").get(id) as {
      closed_at: number | null;
    }
  ).closed_at;
}

beforeEach(() => {
  db = openDatabase(":memory:");
  clock = { now: NOW };
  timeouts = [];
  speakFirst = true;
  closer = fakeCloser() as typeof closer;
});

const asked = (cue: string) => `[Stage direction] ${cue}`;

function lastEntry() {
  return (
    db.prepare("SELECT last_entry_at FROM relationship").get() as
      | { last_entry_at: number | null }
      | undefined
  )?.last_entry_at;
}

describe("SpeakingFirst.enter", () => {
  it("greets after time away, retries earlier closes, and notes the entry once the cue is asked for", async () => {
    seen(NOW - 3 * DAY);
    const speaking = make();
    expect(await speaking.enter()).toBe(RETURN_CUE);
    expect(closer.retryPending).toHaveBeenCalledTimes(1);
    // A page that went before asking (a reload) got no greeting.
    expect(lastEntry()).toBeNull();
    clock.now += 1_000;
    expect(speaking.cueAsked("d1", asked(RETURN_CUE))).toBeNull();
    expect(lastEntry()).toBe(NOW + 1_000);
  });

  it("doesn't repeat a greeting nobody answered, but greets a reload that never asked", async () => {
    seen(NOW - 3 * DAY);
    const speaking = make();
    expect(await speaking.enter()).toBe(RETURN_CUE);
    clock.now += 60_000;
    expect(await speaking.enter()).toBe(RETURN_CUE);
    speaking.cueAsked("d1", asked(RETURN_CUE));
    clock.now += 60_000;
    expect(await speaking.enter()).toBeNull();
  });

  it("stays quiet with the setting off", async () => {
    speakFirst = false;
    expect(await make().enter()).toBeNull();
    expect(db.prepare("SELECT * FROM relationship").all()).toEqual([]);
  });

  it("waits for a running close, then decides with what it finished", async () => {
    seen(NOW - 3 * DAY);
    (closer as unknown as ReturnType<typeof fakeCloser>).start();
    const entry = make().enter();
    await Promise.resolve();
    thread("t"); // the close opened a thread
    closer.finish();
    expect(await entry).toBe(RETURN_WITH_THREAD_CUE);
    expect(closer.abortAll).not.toHaveBeenCalled();
  });

  it("stops a close that runs past the wait, and still greets", async () => {
    seen(NOW - 3 * DAY);
    (closer as unknown as ReturnType<typeof fakeCloser>).start();
    const speaking = make();
    const entry = speaking.enter();
    await Promise.resolve();
    clock.now += WAIT_MS;
    for (const t of timeouts.filter((t) => t.at <= clock.now)) t.run();
    expect(await entry).toBe(RETURN_CUE);
    expect(closer.abortAll).toHaveBeenCalledTimes(1);
    // Left for the next entry or silence tick, so her greeting and the
    // user's answer have the model.
    speaking.cueAsked("d1", asked(RETURN_CUE));
    speaking.settled("d1", "held");
    expect(closer.retryPending).toHaveBeenCalledTimes(1);
  });

  it("counts a thread from its session's end, not a late close", async () => {
    seen(NOW - 3 * DAY);
    db.prepare(
      `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at, ended_at)
       VALUES ('old', ?, ?, ?, ?, ?)`,
    ).run(
      SCOPE.userId,
      SCOPE.characterId,
      NOW - 3 * DAY,
      NOW - 3 * DAY,
      NOW - 3 * DAY,
    );
    db.prepare(
      `INSERT INTO threads (id, user_id, character_id, text, source_session_id, expires_at, created_at)
       VALUES ('t', ?, ?, 'interview', 'old', ?, ?)`,
    ).run(SCOPE.userId, SCOPE.characterId, NOW + DAY, NOW - 1_000);
    expect(await make().enter()).toBe(RETURN_WITH_THREAD_CUE);
  });

  it("doesn't wait for a close when she stays quiet", async () => {
    seen(NOW - 60_000);
    (closer as unknown as ReturnType<typeof fakeCloser>).start();
    expect(await make().enter()).toBeNull();
    expect(closer.abortAll).not.toHaveBeenCalled();
  });
});

describe("SpeakingFirst.enter: a visit that ends during the wait", () => {
  /** Her entry, held by an earlier session's memory step until `release`. */
  async function heldEntry(stillVisiting: () => boolean) {
    seen(NOW - 3 * DAY);
    db.prepare(
      `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at, ended_at)
       VALUES ('old', ?, ?, ?, ?, ?)`,
    ).run(
      SCOPE.userId,
      SCOPE.characterId,
      NOW - 3 * DAY,
      NOW - 3 * DAY,
      NOW - 3 * DAY,
    );
    db.prepare(
      "INSERT INTO turns (id, session_id, role, text, at) VALUES ('t1', 'old', 'user', 'hi', ?)",
    ).run(NOW - 3 * DAY);
    let release!: () => void;
    const generateResponse = vi.fn(
      (_messages: unknown, options?: { signal?: AbortSignal }) =>
        new Promise<string>((resolve, reject) => {
          release = () => resolve(JSON.stringify({ summary: "They said hi." }));
          options?.signal?.addEventListener("abort", () =>
            reject(options.signal!.reason),
          );
        }),
    );
    const real = new SessionCloser({
      db,
      scope: SCOPE,
      memory: new InMemoryMemory(),
      llm: { generateResponse },
      now: () => clock.now,
      partTokens: 1_000,
      threadTokens: 500,
    });
    closer = real as unknown as typeof closer;
    const entry = make().enter(stillVisiting);
    await vi.waitFor(() => expect(generateResponse).toHaveBeenCalled());
    return { entry, release, idle: () => real.idle() };
  }

  function waitRunsOut() {
    clock.now += WAIT_MS;
    for (const t of timeouts.filter((t) => t.at <= clock.now)) t.run();
  }

  const memoryDoneAt = () =>
    db.prepare("SELECT memory_done_at AS at FROM sessions").get();

  it("gives no cue, and leaves the memory step to finish", async () => {
    let visiting = true;
    const { entry, release, idle } = await heldEntry(() => visiting);
    visiting = false; // her window closed
    waitRunsOut();
    const cue = await entry;
    release();
    await idle();
    expect(memoryDoneAt()).toEqual({ at: NOW + WAIT_MS });
    expect(cue).toBeNull();
  });

  it("stops the memory step and greets while the visit goes on", async () => {
    const { entry, idle } = await heldEntry(() => true);
    waitRunsOut();
    expect(await entry).toBe(RETURN_CUE);
    await idle();
    expect(memoryDoneAt()).toEqual({ at: null });
  });
});

describe("SpeakingFirst: the thread she raises", () => {
  async function cued() {
    seen(NOW - 3 * DAY);
    thread("t");
    const speaking = make();
    expect(await speaking.enter()).toBe(RETURN_WITH_THREAD_CUE);
    return speaking;
  }
  const cue = asked(RETURN_WITH_THREAD_CUE);

  it("names the thread for the cue's request, also on a tool round, and closes it once her line is in a session", async () => {
    const speaking = await cued();
    expect(speaking.cueAsked("d1", cue)).toBe("t");
    expect(speaking.cueAsked("d1", cue)).toBe("t");
    // Given once: another input carrying the same text is not the cue.
    expect(speaking.cueAsked("d2", cue)).toBeNull();
    clock.now += 5_000;
    speaking.settled("d1", "session");
    expect(closedAt("t")).toBe(NOW + 5_000);
  });

  it("closes it for a held line once the user's next line opens a session", async () => {
    const speaking = await cued();
    speaking.cueAsked("d1", cue);
    speaking.settled("d1", "held");
    expect(closedAt("t")).toBeNull();
    speaking.userSpoke();
    expect(closedAt("t")).toBe(NOW);
  });

  it("leaves it open when her held line is dropped at the next entry", async () => {
    const speaking = await cued();
    speaking.cueAsked("d1", cue);
    speaking.settled("d1", "held");
    clock.now += 3 * DAY;
    await speaking.enter();
    speaking.userSpoke();
    expect(closedAt("t")).toBeNull();
  });

  it("leaves it open when her line wasn't kept, or her context didn't carry it", async () => {
    const speaking = await cued();
    speaking.cueAsked("d1", cue);
    speaking.settled("d1", null);
    expect(closedAt("t")).toBeNull();

    clock.now += 11 * 60_000;
    expect(await speaking.enter()).toBe(RETURN_WITH_THREAD_CUE);
    speaking.cueAsked("d2", cue);
    speaking.notRaised("d2");
    speaking.settled("d2", "session");
    expect(closedAt("t")).toBeNull();
  });

  it("ignores a direction that isn't the cue", async () => {
    const speaking = await cued();
    expect(
      speaking.cueAsked("d1", "[Stage direction] something else"),
    ).toBeNull();
    speaking.settled("d1", "session");
    expect(closedAt("t")).toBeNull();
    expect(lastEntry()).toBeNull();
  });
});

describe("SpeakingFirst: a tab come back to", () => {
  it("greets like an entry, keeping the visit's held lines", async () => {
    seen(NOW - 3 * DAY);
    const speaking = make();
    expect(await speaking.enter()).toBe(RETURN_CUE);
    speaking.cueAsked("d1", asked(RETURN_CUE));
    conversations.replyProduced({ id: "d1", type: "direction" }, "おかえり");
    conversations.settled("d1", true);
    clock.now += 40 * 60_000;
    expect(await speaking.returned()).toBe(RETURN_CUE);
    expect(db.prepare("SELECT COUNT(*) AS n FROM held_lines").get()).toEqual({
      n: 1,
    });
  });

  it("doesn't ask again about a thread raised in a greeting nobody answered", async () => {
    seen(NOW - 3 * DAY);
    thread("t");
    const speaking = make();
    expect(await speaking.enter()).toBe(RETURN_WITH_THREAD_CUE);
    speaking.cueAsked("d1", asked(RETURN_WITH_THREAD_CUE));
    speaking.settled("d1", "held");
    clock.now += 40 * 60_000;
    expect(await speaking.returned()).toBe(RETURN_CUE);
  });

  it("stays quiet when they talked a few minutes before hiding the tab", async () => {
    seen(NOW - 3 * DAY);
    const speaking = make();
    await speaking.enter();
    clock.now += 60 * 60_000;
    conversations.userLine("u1", "hi");
    clock.now += 5 * 60_000;
    expect(await speaking.returned()).toBeNull();
  });
});

describe("SpeakingFirst: seen back by the camera", () => {
  async function talking() {
    seen(NOW - 3 * DAY);
    const speaking = make();
    await speaking.enter();
    conversations.userLine("u1", "hi");
    speaking.userSpoke();
    return speaking;
  }

  it("notices a short step away, and doesn't note an entry for it", async () => {
    const speaking = await talking();
    clock.now += 4 * 60_000;
    const before = lastEntry();
    expect(await speaking.back()).toBe(BACK_CUE);
    speaking.cueAsked("d1", asked(BACK_CUE));
    expect(lastEntry()).toBe(before);
  });

  it("welcomes them back after a longer one", async () => {
    const speaking = await talking();
    clock.now += 40 * 60_000;
    expect(await speaking.back()).toBe(RETURN_CUE);
  });
});

describe("SpeakingFirst: silence", () => {
  async function entered() {
    seen(NOW - 3 * DAY);
    const speaking = make();
    await speaking.enter();
    return speaking;
  }

  it("makes a remark after the silence, not before", async () => {
    const speaking = await entered();
    clock.now += SILENCE_MS - 1;
    expect(speaking.silence()).toBeNull();
    clock.now += 1;
    expect(speaking.silence()).toBe(SILENCE_CUE);
  });

  it("stops after her lines go unanswered, and starts again once the user speaks", async () => {
    const speaking = await entered();
    speaking.cueAsked("d0", asked(RETURN_CUE)); // the greeting counts
    for (let i = 1; i < MAX_UNANSWERED; i++) {
      clock.now += SILENCE_MS;
      expect(speaking.silence()).toBe(SILENCE_CUE);
      speaking.cueAsked(`d${i}`, asked(SILENCE_CUE));
    }
    clock.now += SILENCE_MS;
    expect(speaking.silence()).toBeNull();

    conversations.userLine("u1", "hi");
    speaking.userSpoke();
    clock.now += SILENCE_MS;
    expect(speaking.silence()).toBe(SILENCE_CUE);
  });

  it("counts her last cue as activity, even before its line settles", async () => {
    const speaking = await entered();
    clock.now += SILENCE_MS;
    speaking.silence();
    speaking.cueAsked("d1", asked(SILENCE_CUE));
    clock.now += SILENCE_MS - 1;
    expect(speaking.silence()).toBeNull();
  });

  it("retries closes on a quiet tick, not on one where she speaks", async () => {
    const speaking = await entered();
    closer.retryPending.mockClear();
    clock.now += SILENCE_MS;
    expect(speaking.silence()).toBe(SILENCE_CUE);
    expect(closer.retryPending).not.toHaveBeenCalled();
    speaking.cueAsked("d1", asked(SILENCE_CUE));
    clock.now += 60_000;
    expect(speaking.silence()).toBeNull();
    expect(closer.retryPending).toHaveBeenCalledTimes(1);
  });

  it("stays quiet while a close runs, and with the setting off", async () => {
    const speaking = await entered();
    clock.now += SILENCE_MS;
    (closer as unknown as ReturnType<typeof fakeCloser>).start();
    expect(speaking.silence()).toBeNull();
    closer.finish();
    speakFirst = false;
    expect(speaking.silence()).toBeNull();
  });

  it("doesn't note an entry for a remark", async () => {
    const speaking = await entered();
    clock.now += SILENCE_MS;
    speaking.silence();
    speaking.cueAsked("d1", asked(SILENCE_CUE));
    expect(lastEntry()).toBeNull();
  });
});
