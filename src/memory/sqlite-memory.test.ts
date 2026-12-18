import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Candidate, ExtractionInput, FactExtractor } from "./extractor";
import { memoryContract } from "./memory.contract";
import {
  IngestConflictError,
  SqliteMemory,
  type SqliteMemoryOptions,
} from "./sqlite-memory";
import type { MemoryScope, Turn } from "./types";

const SCOPE: MemoryScope = { userId: "local", characterId: "okaeri" };

/** Remembers each user line it is given, as it is. */
const echoExtractor: FactExtractor = {
  extract: async ({ turns }) =>
    turns
      .filter((turn) => turn.role === "user")
      .map((turn) => ({
        action: "add" as const,
        text: turn.text,
        importance: 0.5,
        sourceTurnId: turn.id,
      })),
};

function scripted(...replies: Array<Candidate[] | Error>) {
  const inputs: ExtractionInput[] = [];
  const extractor: FactExtractor = {
    extract: vi.fn(async (input: ExtractionInput) => {
      inputs.push(input);
      const reply = replies.shift();
      if (reply === undefined) throw new Error("no reply scripted");
      if (reply instanceof Error) throw reply;
      return reply;
    }),
  };
  return { extractor, inputs };
}

let ids = 0;
function makeMemory(options: Partial<SqliteMemoryOptions> = {}) {
  return new SqliteMemory({
    db: new DatabaseSync(":memory:"),
    extractor: echoExtractor,
    newId: () => `id-${++ids}`,
    ...options,
  });
}

/** Two memories on one database: one to set facts up, one under test. */
function sharedDb() {
  const db = new DatabaseSync(":memory:");
  return {
    setup: new SqliteMemory({ db, extractor: echoExtractor }),
    make: (options: Partial<SqliteMemoryOptions>) =>
      new SqliteMemory({ db, extractor: echoExtractor, ...options }),
  };
}

const user = (id: string, text: string, at: number): Turn => ({
  id,
  role: "user",
  text,
  at,
});
const her = (id: string, text: string, at: number): Turn => ({
  id,
  role: "assistant",
  text,
  at,
});

describe("SqliteMemory: the Memory contract", () => {
  memoryContract(() => makeMemory());
});

describe("SqliteMemory.ingest", () => {
  it("writes nothing when the extractor fails, and a retry picks the turns up", async () => {
    const { extractor } = scripted(new Error("model down"), [
      { action: "add", text: "Likes tea", importance: 0.5, sourceTurnId: "u1" },
    ]);
    const memory = makeMemory({ extractor });
    const turns = [user("u1", "I like tea", 1_000)];

    await expect(memory.ingest(SCOPE, "s1", turns)).rejects.toThrow(
      "model down",
    );
    expect(await memory.list(SCOPE)).toEqual([]);

    await memory.ingest(SCOPE, "s1", turns);
    expect((await memory.list(SCOPE)).map((item) => item.text)).toEqual([
      "Likes tea",
    ]);
    expect(extractor.extract).toHaveBeenCalledTimes(2);
  });

  it("dates a fact by the line it came from", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", [user("u1", "I like tea", 1_234)]);
    expect((await memory.list(SCOPE))[0]!.createdAt).toBe(1_234);
  });

  it("gives a chunk only the context lines that fit their budget, nearest first", async () => {
    const run = scripted([], [], []);
    // With 30 overhead each: u1 costs 130, u2 32, u3 31.
    const turns = [
      user("u1", "x".repeat(400), 1),
      user("u2", "short", 2),
      user("u3", "now", 3),
    ];
    await makeMemory({
      extractor: run.extractor,
      chunkTokens: 40,
      contextTokens: 40,
    }).ingest(SCOPE, "s1", turns);
    expect(run.inputs.map((input) => input.turns.map((t) => t.id))).toEqual([
      ["u1"],
      ["u2"],
      ["u3"],
    ]);
    expect(run.inputs[2]!.context.map((t) => t.id)).toEqual(["u2"]);
    expect(run.inputs[1]!.context).toEqual([]);
  });

  it("splits a long session into chunks, each with earlier turns as context, and keeps the chunks before a failure", async () => {
    const { setup, make } = sharedDb();
    const first = scripted(
      [{ action: "add", text: "A", importance: 0.5, sourceTurnId: "u1" }],
      new Error("model down"),
    );
    // 3 Hangul characters each, so one chunk per turn.
    const turns = [
      user("u1", "첫째다", 1),
      user("u2", "둘째다", 2),
      user("u3", "셋째다", 3),
    ];

    await expect(
      make({
        extractor: first.extractor,
        chunkTokens: 3,
        contextTurns: 1,
      }).ingest(SCOPE, "s1", turns),
    ).rejects.toThrow("model down");
    expect((await setup.list(SCOPE)).map((item) => item.text)).toEqual(["A"]);
    expect(first.inputs.map((input) => input.turns.map((t) => t.id))).toEqual([
      ["u1"],
      ["u2"],
    ]);
    expect(first.inputs[1]!.context.map((t) => t.id)).toEqual(["u1"]);

    const retry = scripted(
      [{ action: "add", text: "B", importance: 0.5, sourceTurnId: "u2" }],
      [{ action: "add", text: "C", importance: 0.5, sourceTurnId: "u3" }],
    );
    await make({ extractor: retry.extractor, chunkTokens: 3 }).ingest(
      SCOPE,
      "s1",
      turns,
    );
    expect(retry.inputs.map((input) => input.turns[0]!.id)).toEqual([
      "u2",
      "u3",
    ]);
    expect((await setup.list(SCOPE)).map((item) => item.text).sort()).toEqual([
      "A",
      "B",
      "C",
    ]);
  });

  it("calls no model for a chunk of her lines alone, but marks them ingested", async () => {
    const { extractor } = scripted();
    const memory = makeMemory({ extractor });
    await memory.ingest(SCOPE, "s1", [her("a1", "Welcome back", 1)]);
    await memory.ingest(SCOPE, "s1", [her("a1", "Welcome back", 1)]);
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it("shows the extractor the known facts, and applies an update and a retract", async () => {
    const { setup, make } = sharedDb();
    await setup.ingest(SCOPE, "s1", [
      user("u1", "Lives in Seoul", 1_000),
      user("u2", "Has a cat", 1_100),
    ]);
    const [cat, seoul] = await setup.list(SCOPE);

    const { extractor, inputs } = scripted([
      {
        action: "update",
        targetId: seoul!.id,
        text: "Lives in Busan",
        importance: 0.6,
        sourceTurnId: "u3",
      },
      { action: "retract", targetId: cat!.id, sourceTurnId: "u3" },
    ]);
    await make({ extractor, newId: () => "new-id" }).ingest(SCOPE, "s2", [
      user("u3", "I moved to Busan and gave the cat to my sister", 2_000),
    ]);

    expect(inputs[0]!.facts.map((fact) => fact.text).sort()).toEqual([
      "Has a cat",
      "Lives in Seoul",
    ]);
    expect(await setup.list(SCOPE)).toEqual([
      { id: "new-id", text: "Lives in Busan", createdAt: 2_000 },
    ]);
  });

  it("drops an update whose target the user removed while the model worked", async () => {
    const { setup, make } = sharedDb();
    await setup.ingest(SCOPE, "s1", [user("u1", "Lives in Seoul", 1_000)]);
    const [seoul] = await setup.list(SCOPE);

    const extractor: FactExtractor = {
      extract: async () => {
        await setup.remove(SCOPE, seoul!.id);
        return [
          {
            action: "update",
            targetId: seoul!.id,
            text: "Lives in Busan",
            importance: 0.6,
            sourceTurnId: "u2",
          },
        ];
      },
    };
    await make({ extractor }).ingest(SCOPE, "s2", [
      user("u2", "I moved to Busan", 2_000),
    ]);
    expect(await setup.list(SCOPE)).toEqual([]);
  });

  it("runs passes over one session one at a time, each from where the last left off", async () => {
    const extract = vi.fn(echoExtractor.extract);
    const memory = makeMemory({ extractor: { extract } });
    const turns = [
      user("u1", "I like tea", 1_000),
      user("u2", "and cats", 1_100),
    ];
    await Promise.all([
      memory.ingest(SCOPE, "s1", turns),
      memory.ingest(SCOPE, "s1", turns),
      memory.ingest(SCOPE, "s1", [...turns, user("u3", "and rain", 1_200)]),
    ]);
    expect((await memory.list(SCOPE)).map((item) => item.text)).toEqual([
      "and rain",
      "and cats",
      "I like tea",
    ]);
    expect(
      extract.mock.calls.map(([input]) => input.turns.map((t) => t.id)),
    ).toEqual([["u1", "u2"], ["u3"]]);
  });

  it("refuses, writing nothing, when another connection ingested the same turns meanwhile", async () => {
    const { setup, make } = sharedDb();
    const turns = [user("u1", "I like tea", 1_000)];
    const other = make({
      extractor: {
        extract: async (input) => {
          // The other process commits while this one waits on its model.
          await setup.ingest(SCOPE, "s1", turns);
          return echoExtractor.extract(input);
        },
      },
    });
    await expect(other.ingest(SCOPE, "s1", turns)).rejects.toBeInstanceOf(
      IngestConflictError,
    );
    expect(await setup.list(SCOPE)).toHaveLength(1);
  });

  it("keeps facts and the ledger in the database file", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "okaeri-memory-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "okaeri.db");
    const turns = [user("u1", "I like tea", 1_000)];

    const first = new DatabaseSync(file);
    await new SqliteMemory({ db: first, extractor: echoExtractor }).ingest(
      SCOPE,
      "s1",
      turns,
    );
    first.close();

    const second = new DatabaseSync(file);
    const { extractor } = scripted();
    const reopened = new SqliteMemory({ db: second, extractor });
    await reopened.ingest(SCOPE, "s1", turns);
    expect(extractor.extract).not.toHaveBeenCalled();
    expect(await reopened.list(SCOPE)).toHaveLength(1);
    second.close();
  });
});

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const run of cleanup.splice(0)) run();
});

describe("SqliteMemory edge cases", () => {
  it("counts a repeated turn id once, in one chunk or across chunks", async () => {
    const extract = vi.fn(echoExtractor.extract);
    const memory = makeMemory({ extractor: { extract }, chunkTokens: 1 });
    await memory.ingest(SCOPE, "s1", [
      user("u1", "가나", 1),
      user("u2", "다", 2),
      user("u1", "가", 3),
    ]);
    expect((await memory.list(SCOPE)).map((item) => item.text)).toEqual([
      "다",
      "가나",
    ]);

    const together = makeMemory();
    await together.ingest(SCOPE, "s1", [
      user("u1", "tea", 1),
      user("u1", "tea again", 2),
    ]);
    expect(await together.list(SCOPE)).toHaveLength(1);
  });

  it("keeps a session id reused in another scope apart", async () => {
    const { setup } = sharedDb();
    const other: MemoryScope = { userId: "local", characterId: "other" };
    const turns = [user("u1", "I like tea", 1)];
    await setup.ingest(SCOPE, "s1", turns);
    await setup.ingest(other, "s1", turns);
    expect(await setup.list(other)).toHaveLength(1);
  });

  it("doesn't let a late retry of an old session overwrite a newer fact", async () => {
    const { setup, make } = sharedDb();
    await setup.ingest(SCOPE, "new", [user("u9", "Lives in Busan", 5_000)]);
    const [busan] = await setup.list(SCOPE);
    const { extractor } = scripted([
      {
        action: "update",
        targetId: busan!.id,
        text: "Lives in Seoul",
        importance: 0.6,
        sourceTurnId: "u1",
      },
    ]);
    await make({ extractor }).ingest(SCOPE, "old", [
      user("u1", "I live in Seoul", 1_000),
    ]);
    expect((await setup.list(SCOPE)).map((item) => item.text)).toEqual([
      "Lives in Busan",
    ]);
  });

  it("rolls the whole pass back when a write fails partway", async () => {
    let calls = 0;
    const db = new DatabaseSync(":memory:");
    const memory = new SqliteMemory({
      db,
      extractor: echoExtractor,
      newId: () => {
        calls += 1;
        if (calls === 2) throw new Error("disk full");
        return `id-${calls}`;
      },
    });
    const turns = [user("u1", "tea", 1), user("u2", "cats", 2)];
    await expect(memory.ingest(SCOPE, "s1", turns)).rejects.toThrow(
      "disk full",
    );
    expect(await memory.list(SCOPE)).toEqual([]);
    expect(db.isTransaction).toBe(false);

    await memory.ingest(SCOPE, "s1", turns);
    expect(await memory.list(SCOPE)).toHaveLength(2);
  });

  it("keeps a removed item out of recall too", async () => {
    const memory = makeMemory();
    await memory.ingest(SCOPE, "s1", [user("u1", "tea", 1)]);
    const [tea] = await memory.list(SCOPE);
    await memory.remove(SCOPE, tea!.id);
    await memory.ingest(SCOPE, "s1", [user("u1", "tea", 1)]);
    expect(await memory.recall(SCOPE, { now: 2, budgetTokens: 1_000 })).toEqual(
      [],
    );
  });

  it("starts nothing when aborted before, and discards a chunk aborted while the model worked", async () => {
    const memory = makeMemory();
    const turns = [user("u1", "tea", 1)];
    const reason = new Error("conversation deleted");
    await expect(
      memory.ingest(SCOPE, "s1", turns, { signal: AbortSignal.abort(reason) }),
    ).rejects.toBe(reason);

    const controller = new AbortController();
    const aborting = makeMemory({
      extractor: {
        extract: async (input, signal) => {
          expect(signal).toBe(controller.signal);
          controller.abort(reason);
          return echoExtractor.extract(input);
        },
      },
    });
    await expect(
      aborting.ingest(SCOPE, "s1", turns, { signal: controller.signal }),
    ).rejects.toBe(reason);
    expect(await aborting.list(SCOPE)).toEqual([]);
    expect(await memory.list(SCOPE)).toEqual([]);
  });

  it("stops a pass waiting its turn as soon as it is aborted", async () => {
    let release!: () => void;
    const memory = makeMemory({
      extractor: {
        extract: async (input) => {
          await new Promise<void>((resolve) => (release = resolve));
          return echoExtractor.extract(input);
        },
      },
    });
    const turns = [user("u1", "tea", 1)];
    const first = memory.ingest(SCOPE, "s1", turns);
    const controller = new AbortController();
    const waiting = memory.ingest(SCOPE, "s1", turns, {
      signal: controller.signal,
    });
    const reason = new Error("conversation deleted");
    controller.abort(reason);

    await expect(waiting).rejects.toBe(reason);
    release();
    await first;
    expect(await memory.list(SCOPE)).toHaveLength(1);
  });

  it("keeps the next pass waiting for a running one when a pass between them is aborted", async () => {
    let release!: () => void;
    const extract = vi.fn(async (input: ExtractionInput) => {
      if (extract.mock.calls.length === 1) {
        await new Promise<void>((resolve) => (release = resolve));
      }
      return echoExtractor.extract(input);
    });
    const memory = makeMemory({ extractor: { extract } });
    const turns = [user("u1", "tea", 1)];

    const first = memory.ingest(SCOPE, "s1", turns);
    const controller = new AbortController();
    const aborted = memory.ingest(SCOPE, "s1", turns, {
      signal: controller.signal,
    });
    controller.abort();
    await expect(aborted).rejects.toThrow();

    const third = memory.ingest(SCOPE, "s1", [...turns, user("u2", "cats", 2)]);
    await vi.waitFor(() => expect(extract).toHaveBeenCalledTimes(1));
    release();
    await Promise.all([first, third]);

    expect(
      extract.mock.calls.map(([input]) => input.turns.map((t) => t.id)),
    ).toEqual([["u1"], ["u2"]]);
    expect(await memory.list(SCOPE)).toHaveLength(2);
  });

  it("overwrites a removed item's text in the database file", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "okaeri-memory-"));
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, "okaeri.db");
    const db = new DatabaseSync(file);
    const memory = new SqliteMemory({ db, extractor: echoExtractor });

    const secret = await memory.add(SCOPE, "secret-marker-text");
    await memory.add(SCOPE, "something to keep");
    await memory.remove(SCOPE, secret.id);
    db.close();

    expect(readFileSync(file).includes("secret-marker-text")).toBe(false);
    expect(readFileSync(file).includes("something to keep")).toBe(true);
  });
});
