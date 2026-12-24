import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { GET } from "./route";

// The shipped character, whatever the shell sets.
vi.stubEnv("OKAERI_CHARACTER", "");

describe("GET /api/character/model", () => {
  it("serves the character's model from its folder", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = new Uint8Array(await response.arrayBuffer());
    const file = readFileSync(
      join(process.cwd(), "characters", "stella", "model.iki"),
    );
    expect(body.byteLength).toBe(file.byteLength);
  });
});
