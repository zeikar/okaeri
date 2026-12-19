import { readFileSync } from "node:fs";
import { join } from "node:path";

import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { GET } from "./route";

// The shipped character, whatever the shell sets.
vi.stubEnv("OKAERI_CHARACTER", "");

const get = (headers: Record<string, string> = {}) =>
  GET(
    new NextRequest("http://127.0.0.1:3003/api/character/model", { headers }),
  );

describe("GET /api/character/model", () => {
  it("serves the character's model from its folder", async () => {
    const response = await get({ host: "127.0.0.1:3003" });
    expect(response.status).toBe(200);
    const body = new Uint8Array(await response.arrayBuffer());
    const file = readFileSync(
      join(process.cwd(), "characters", "stella", "model.iki"),
    );
    expect(body.byteLength).toBe(file.byteLength);
  });

  it("refuses a page on another host or origin", async () => {
    expect((await get({ host: "evil.example:3003" })).status).toBe(403);
    expect(
      (await get({ host: "127.0.0.1:3003", origin: "http://evil.example" }))
        .status,
    ).toBe(403);
  });
});
