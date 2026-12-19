import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { App } from "../../../server/app";
import type { MemoryView } from "../../lib/memory-view";

const holder = vi.hoisted(() => ({ app: undefined as App | undefined }));
vi.mock("../../../server/app", async (original) => ({
  ...(await original<typeof import("../../../server/app")>()),
  getApp: () => holder.app,
}));

import { createApp } from "../../../server/app";
import { POST } from "./route";

const NOW = new Date(2026, 11, 18, 20, 0).getTime();

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new NextRequest("http://127.0.0.1:3003/api/memory", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

async function memoryOf(response: Response): Promise<MemoryView> {
  expect(response.status).toBe(200);
  return ((await response.json()) as { memory: MemoryView }).memory;
}

beforeEach(() => {
  holder.app = createApp({
    databasePath: ":memory:",
    now: () => NOW,
    timers: { setTimeout: () => 0, clearTimeout: () => {} },
  });
});

afterEach(() => {
  holder.app?.db.close();
});

describe("POST /api/memory", () => {
  it("reads, adds and deletes, answering with the new contents", async () => {
    expect((await memoryOf(await post({ op: "read" }))).items).toEqual([]);
    const added = await memoryOf(
      await post({ op: "add", text: "  땅콩 알레르기가 있다 " }),
    );
    expect(added.items.map((i) => i.text)).toEqual(["땅콩 알레르기가 있다"]);
    const deleted = await memoryOf(
      await post({ op: "delete", kind: "item", id: added.items[0]!.id }),
    );
    expect(deleted.items).toEqual([]);
  });

  it("turns speaking first off and on", async () => {
    const off = await memoryOf(await post({ op: "speak-first", on: false }));
    expect(off.speakFirst.on).toBe(false);
    const on = await memoryOf(await post({ op: "speak-first", on: true }));
    expect(on.speakFirst.on).toBe(true);
  });

  it("refuses to delete the conversation going on", async () => {
    holder
      .app!.db.prepare(
        `INSERT INTO sessions (id, user_id, character_id, started_at, last_user_at)
         VALUES ('open', 'local', '${holder.app!.scope.characterId}', ?, ?)`,
      )
      .run(NOW, NOW);
    const response = await post({
      op: "delete",
      kind: "conversation",
      id: "open",
    });
    expect(response.status).toBe(409);
  });

  it.each([
    {},
    { op: "drop" },
    { op: "add", text: "  " },
    { op: "add", text: "x".repeat(501) },
    { op: "delete", kind: "memory_facts", id: "x" },
    { op: "delete", kind: "toString", id: "x" },
    { op: "delete", kind: "item" },
    { op: "retry" },
    { op: "speak-first", on: "no" },
  ])("refuses %j", async (body) => {
    expect((await post(body)).status).toBe(400);
  });

  it("refuses a page from another origin", async () => {
    expect(
      (await post({ op: "read" }, { origin: "http://evil.example" })).status,
    ).toBe(403);
  });
});
