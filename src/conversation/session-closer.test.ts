import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openDatabase } from "../db/sqlite";
import { InMemoryMemory } from "../memory/in-memory-memory";
import { SqliteMemory } from "../memory/sqlite-memory";
import type { Memory } from "../memory/types";
import {
  MAX_ACTIVE_REQUESTS,
  MAX_FAILURES,
  SessionCloser,
  THREAD_GRACE_MS,
  THREAD_LIFETIME_MS,
  threadExpiry,
} from "./session-closer";

const SCOPE = { userId: "local", characterId: "okaeri" };
const NOW = new Date(2026, 11, 18, 12, 0).getTime();

let db: DatabaseSync;
let memory: Memory;
let replies: (string | Error)[];
let llm: { generateResponse: ReturnType<typeof vi.fn> };
let ids: number;

function make(): SessionCloser {
  return new SessionCloser({
    db,
    scope: SCOPE,
    memory,
    llm,
    now: () => NOW,
    partTokens: 1_000,
    threadTokens: 500,
    newId: () => `new${++ids}`,
  });
}

/** A session of one user line, starting `agoMs` before NOW, 30 s long. */
function addSession(
  id: string,
  ended = true,
  agoMs = 60_000,
  line = "금요일에 면접 있어",
) {
  db.prepare(
    `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at, ended_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    SCOPE.userId,
    SCOPE.characterId,
    NOW - agoMs,
    NOW - agoMs,
    ended ? NOW - agoMs + 30_000 : null,
  );
  db.prepare(
    "INSERT INTO turns (id, session_id, role, text, at) VALUES (?, ?, 'user', ?, ?)",
  ).run(`${id}-t1`, id, line, NOW - agoMs);
}

function addThread(
  id: string,
  sessionId: string | null,
  expiresAt = NOW + 1e9,
) {
  db.prepare(
    `INSERT INTO threads (id, user_id, character_id, text, source_session_id, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    SCOPE.userId,
    SCOPE.characterId,
    `thread ${id}`,
    sessionId,
    expiresAt,
    NOW - 1e6,
  );
}

function session(id: string) {
  return db
    .prepare(
      "SELECT summary, memory_done_at, memory_failures FROM sessions WHERE id = ?",
    )
    .get(id);
}

function threads() {
  return db
    .prepare(
      "SELECT id, text, source_session_id, event_date, closed_at FROM threads ORDER BY id",
    )
    .all();
}

beforeEach(() => {
  db = openDatabase(":memory:");
  memory = new InMemoryMemory();
  replies = [];
  ids = 0;
  llm = {
    generateResponse: vi.fn(async () => {
      const next = replies.shift();
      if (next === undefined) throw new Error("no scripted reply");
      if (next instanceof Error) throw next;
      return next;
    }),
  };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("SessionCloser", () => {
  it("ingests, then writes the summary and threads and marks the step done", async () => {
    addSession("s0", true, 600_000);
    addSession("s1");
    addThread("old", "s0");
    replies.push(
      JSON.stringify({
        summary: "면접 얘기를 했다",
        newThreads: [{ text: "금요일 면접", date: "2026-12-25" }],
        resolvedThreads: ["h1"],
      }),
    );
    await make().close("s1");

    expect(await memory.list(SCOPE)).toEqual([
      expect.objectContaining({ text: "금요일에 면접 있어" }),
    ]);
    expect(session("s1")).toEqual({
      summary: "면접 얘기를 했다",
      memory_done_at: NOW,
      memory_failures: 0,
    });
    expect(threads()).toEqual([
      expect.objectContaining({
        id: "new1",
        source_session_id: "s1",
        event_date: "2026-12-25",
        closed_at: null,
      }),
      expect.objectContaining({ id: "old", closed_at: NOW }),
    ]);
  });

  it("shows only earlier, open, unexpired threads", async () => {
    addSession("s1");
    addThread("open", null);
    addThread("expired", null, NOW - 1);
    addThread("mine", "s1");
    replies.push('{"summary": "s"}');
    await make().close("s1");
    const data = JSON.parse(llm.generateResponse.mock.calls[0][0][1].content);
    expect(data.openThreads).toEqual([{ id: "h1", text: "thread open" }]);
  });

  it("counts a malformed reply as a failure and writes nothing; stuck after three", async () => {
    addSession("s1");
    const closer = make();
    for (let i = 0; i < MAX_FAILURES + 1; i++) {
      replies.push('{"summary": "s", "newThreads": "none"}');
      await closer.close("s1");
    }
    expect(session("s1")).toEqual({
      summary: null,
      memory_done_at: null,
      memory_failures: MAX_FAILURES,
    });
    // The fourth try never asked the model: the session is stuck.
    expect(llm.generateResponse).toHaveBeenCalledTimes(MAX_FAILURES);
    expect(threads()).toEqual([]);
    expect(console.error).toHaveBeenCalledWith(
      "Closing a session failed: SummaryReplyError",
    );
  });

  it("counts a failed ingest, keeping what it already committed", async () => {
    addSession("s1");
    const failing: Memory = {
      ...memory,
      ingest: vi.fn(async () => {
        throw new Error("model down");
      }),
    };
    memory = failing;
    await make().close("s1");
    expect(session("s1")).toMatchObject({ memory_failures: 1 });
    expect(llm.generateResponse).not.toHaveBeenCalled();
  });

  it("leaves an open, done or unknown session alone", async () => {
    addSession("open", false);
    addSession("done");
    db.prepare(
      "UPDATE sessions SET memory_done_at = 1 WHERE id = 'done'",
    ).run();
    const closer = make();
    await closer.close("open");
    await closer.close("done");
    await closer.close("nope");
    expect(llm.generateResponse).not.toHaveBeenCalled();
  });

  it("joins a run in progress instead of starting a second", async () => {
    addSession("s1");
    replies.push('{"summary": "s"}');
    const closer = make();
    const first = closer.close("s1");
    const second = closer.close("s1");
    expect(second).toBe(first);
    await first;
    expect(llm.generateResponse).toHaveBeenCalledTimes(1);
  });

  it("stops on abort without counting a failure, so it is retried", async () => {
    addSession("s1");
    let started!: () => void;
    const startedCall = new Promise<void>((resolve) => (started = resolve));
    llm.generateResponse.mockImplementation(
      (_messages: unknown, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          started();
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason),
          );
        }),
    );
    const closer = make();
    const run = closer.close("s1");
    await startedCall;
    await closer.abortAll();
    await run;
    expect(session("s1")).toMatchObject({
      memory_failures: 0,
      memory_done_at: null,
    });
  });

  it("forgets one session's close, running or queued, and leaves the rest", async () => {
    addSession("a", true, 120_000);
    addSession("b");
    addSession("c");
    let started!: () => void;
    const startedCall = new Promise<void>((resolve) => (started = resolve));
    llm.generateResponse.mockImplementationOnce(
      (_messages: unknown, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          started();
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason),
          );
        }),
    );
    replies.push('{"summary": "C"}');
    const closer = make();
    const runs = [closer.close("a"), closer.close("b"), closer.close("c")];
    await startedCall;
    await closer.forget("b"); // queued
    await closer.forget("a"); // running
    await Promise.all(runs);
    expect(session("a")).toMatchObject({ summary: null, memory_failures: 0 });
    expect(session("b")).toMatchObject({ summary: null });
    expect(session("c")).toMatchObject({ summary: "C" });
    expect(llm.generateResponse).toHaveBeenCalledTimes(2);
  });

  it("retries every pending session, oldest first, skipping stuck ones", async () => {
    addSession("a");
    addSession("b");
    addSession("stuck");
    db.prepare(
      "UPDATE sessions SET memory_failures = ? WHERE id = 'stuck'",
    ).run(MAX_FAILURES);
    replies.push('{"summary": "A"}', '{"summary": "B"}');
    await make().retryPending();
    expect(session("a")).toMatchObject({ summary: "A" });
    expect(session("b")).toMatchObject({ summary: "B" });
    expect(session("stuck")).toMatchObject({ summary: null });
  });

  it("writes nothing for a session deleted while the model worked", async () => {
    addSession("s1");
    llm.generateResponse.mockImplementation(async () => {
      db.prepare("DELETE FROM sessions WHERE id = 's1'").run();
      return '{"summary": "s", "newThreads": [{"text": "x"}]}';
    });
    await make().close("s1");
    expect(threads()).toEqual([]);
  });
});

describe("SessionCloser: one at a time", () => {
  it("runs sessions one after another, the earliest ended first", async () => {
    addSession("late", true, 60_000);
    addSession("early", true, 600_000);
    const order: string[] = [];
    let inFlight = 0;
    llm.generateResponse.mockImplementation(
      async (messages: { content: string }[]) => {
        inFlight += 1;
        expect(inFlight).toBe(1);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight -= 1;
        const data = JSON.parse(messages[1]!.content);
        order.push(data.period.from);
        return '{"summary": "s"}';
      },
    );
    const closer = make();
    const late = closer.close("late");
    await closer.retryPending();
    await late;
    expect(order).toHaveLength(2);
    expect(order[0]! < order[1]!).toBe(true);
  });

  it("lets a later session resolve a thread the one before it opened", async () => {
    addSession("first", true, 600_000);
    addSession("second", true, 60_000);
    replies.push(
      '{"summary": "a", "newThreads": [{"text": "금요일 면접"}]}',
      '{"summary": "b", "resolvedThreads": ["h1"]}',
    );
    const closer = make();
    await Promise.all([closer.close("second"), closer.close("first")]);
    expect(threads()).toEqual([
      expect.objectContaining({ source_session_id: "first", closed_at: NOW }),
    ]);
  });

  it("joins a run started by a close when retrying at entry", async () => {
    addSession("s1");
    replies.push('{"summary": "s"}');
    const closer = make();
    const closing = closer.close("s1");
    await closer.retryPending();
    await closing;
    expect(llm.generateResponse).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["can't reach", { code: "ECONNREFUSED" }],
    ["has a refused key for", { status: 401 }],
  ])("doesn't count a model it %s, and waits for it", async (_, fields) => {
    addSession("s1");
    replies.push(
      Object.assign(new Error("request failed"), {
        cause: Object.assign(new Error("no"), fields),
      }),
    );
    await make().close("s1");
    expect(session("s1")).toMatchObject({
      memory_failures: 0,
      memory_done_at: null,
    });
  });
});

describe("SessionCloser with SqliteMemory", () => {
  it("resumes after a failed summary without extracting the lines again", async () => {
    addSession("s1");
    const extract = vi.fn(async () => [
      {
        action: "add" as const,
        text: "금요일에 면접이 있다",
        importance: 0.6,
        sourceTurnId: "s1-t1",
      },
    ]);
    memory = new SqliteMemory({ db, extractor: { extract }, now: () => NOW });
    replies.push('{"no": "summary"}', '{"summary": "s"}');
    const closer = make();
    await closer.close("s1");
    expect(session("s1")).toMatchObject({ memory_failures: 1 });
    await closer.close("s1");
    expect(session("s1")).toMatchObject({ summary: "s", memory_failures: 1 });
    expect(extract).toHaveBeenCalledTimes(1);
    expect((await memory.list(SCOPE)).map((item) => item.text)).toEqual([
      "금요일에 면접이 있다",
    ]);
  });
});

describe("SessionCloser: idle", () => {
  it("is busy while a close is queued or running, and idle after", async () => {
    addSession("s1");
    addSession("s2");
    replies.push('{"summary": "a"}', '{"summary": "b"}');
    const closer = make();
    expect(closer.busy).toBe(false);
    void closer.close("s1");
    void closer.close("s2");
    expect(closer.busy).toBe(true);
    await closer.idle();
    expect(closer.busy).toBe(false);
    expect(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM sessions WHERE memory_done_at IS NOT NULL",
        )
        .get(),
    ).toEqual({ n: 2 });
  });
});

describe("SessionCloser: standing requests", () => {
  function requests() {
    return db
      .prepare(
        "SELECT id, text, withdrawn_at FROM standing_requests ORDER BY created_at, rowid",
      )
      .all();
  }

  it("keeps new requests and withdraws the ones taken back", async () => {
    addSession("s0", true, 600_000);
    addSession("s1", true, 60_000, "이제부터 존댓말로 해줘.");
    db.prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, source_session_id, created_at)
       VALUES ('old', ?, ?, '반말로 해줘', 's0', 1)`,
    ).run(SCOPE.userId, SCOPE.characterId);
    replies.push(
      JSON.stringify({
        summary: "s",
        newRequests: ["존댓말로 해줘"],
        withdrawnRequests: ["r1"],
      }),
    );
    await make().close("s1");
    const data = JSON.parse(llm.generateResponse.mock.calls[0][0][1].content);
    expect(data.standingRequests).toEqual([{ id: "r1", text: "반말로 해줘" }]);
    expect(requests()).toEqual([
      // Taken back at the session's end, when the user said so.
      { id: "old", text: "반말로 해줘", withdrawn_at: NOW - 30_000 },
      { id: "new1", text: "존댓말로 해줘", withdrawn_at: null },
    ]);
  });

  it("keeps only the newest requests active", async () => {
    addSession("s1", true, 60_000, "please do one more thing");
    const insert = db.prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (let i = 0; i < MAX_ACTIVE_REQUESTS; i++) {
      insert.run(`r${i}`, SCOPE.userId, SCOPE.characterId, `ask ${i}`, i);
    }
    replies.push('{"summary": "s", "newRequests": ["one more"]}');
    await make().close("s1");
    const active = db
      .prepare(
        "SELECT id FROM standing_requests WHERE withdrawn_at IS NULL ORDER BY created_at",
      )
      .all()
      .map((row) => (row as { id: string }).id);
    expect(active).toHaveLength(MAX_ACTIVE_REQUESTS);
    expect(active).not.toContain("r0");
    expect(active).toContain("new1");
  });
});

describe("SessionCloser: which requests are kept", () => {
  function active() {
    return db
      .prepare(
        "SELECT text, created_at FROM standing_requests WHERE withdrawn_at IS NULL ORDER BY rowid",
      )
      .all();
  }

  it("keeps only the user's own words, once, dated at the session's end", async () => {
    addSession("s1", true, 60_000, '앞으로 나를 "보스"라고   불러!');
    db.prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, created_at)
       VALUES ('a', ?, ?, '짧게 말해', 1)`,
    ).run(SCOPE.userId, SCOPE.characterId);
    replies.push(
      JSON.stringify({
        summary: "s",
        newRequests: [
          '나를 "보스"라고 불러',
          "Call me boss from now on",
          "짧게 말해",
          "반말로 해",
        ],
      }),
    );
    await make().close("s1");
    expect(active()).toEqual([
      { text: "짧게 말해", created_at: 1 },
      { text: '나를 "보스"라고 불러', created_at: NOW - 30_000 },
    ]);
  });

  it("keeps a request asked again after an earlier session, closed late, took it back", async () => {
    addSession("a", true, 600_000, "이제 반말 그만해");
    addSession("b", true, 60_000, "역시 반말로 해줘");
    db.prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, created_at)
       VALUES ('old', ?, ?, '반말로 해줘', 1)`,
    ).run(SCOPE.userId, SCOPE.characterId);
    replies.push('{"summary": "a", "withdrawnRequests": ["r1"]}');
    replies.push('{"summary": "b", "newRequests": ["반말로 해줘"]}');
    const closer = make();
    await closer.close("a");
    await closer.close("b");
    expect(active()).toEqual([
      { text: "반말로 해줘", created_at: NOW - 30_000 },
    ]);
  });

  it("drops a fragment, and one too long to keep whole", async () => {
    addSession("s1", true, 60_000, `나를 보스라고 불러 ${"아".repeat(120)}`);
    replies.push(
      JSON.stringify({
        summary: "s",
        newRequests: ["보스", `나를 보스라고 불러 ${"아".repeat(120)}`],
      }),
    );
    await make().close("s1");
    expect(active()).toEqual([]);
  });

  it("doesn't bring back a request taken back after the session ended", async () => {
    addSession("late", true, 600_000, "나를 보스라고 불러");
    db.prepare(
      `INSERT INTO standing_requests (id, user_id, character_id, text, created_at, withdrawn_at)
       VALUES ('gone', ?, ?, '나를 보스라고 불러', 1, ?)`,
    ).run(SCOPE.userId, SCOPE.characterId, NOW - 60_000);
    replies.push('{"summary": "s", "newRequests": ["나를 보스라고 불러"]}');
    await make().close("late");
    expect(active()).toEqual([]);
  });
});

describe("threadExpiry", () => {
  it("is a grace period after the end of its day, or a lifetime without one", () => {
    const dayEnd = new Date(2026, 11, 26).getTime();
    expect(threadExpiry("2026-12-25", NOW, NOW)).toBe(dayEnd + THREAD_GRACE_MS);
    expect(threadExpiry(null, NOW - 5_000, NOW)).toBe(
      NOW - 5_000 + THREAD_LIFETIME_MS,
    );
  });

  it("gives a thread dated in the past at least a day", () => {
    expect(threadExpiry("2020-01-01", NOW, NOW)).toBe(NOW + 24 * 60 * 60_000);
    // A session closed weeks late: its undated thread is already past its life.
    expect(threadExpiry(null, NOW - 30 * 24 * 60 * 60_000, NOW)).toBe(
      NOW + 24 * 60 * 60_000,
    );
  });
});
