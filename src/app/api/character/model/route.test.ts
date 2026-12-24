import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { GET } from "./route";

// The shipped character, whatever the shell sets.
vi.stubEnv("OKAERI_CHARACTER", "");

const get = () => GET(new Request("http://127.0.0.1:3003/api/character/model"));

describe("GET /api/character/model", () => {
  it("serves the character's model from its folder", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    const body = new Uint8Array(await response.arrayBuffer());
    const file = readFileSync(
      join(process.cwd(), "characters", "stella", "model.iki"),
    );
    expect(body.byteLength).toBe(file.byteLength);
  });
});
