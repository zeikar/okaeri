import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { serveFile } from "../../serve-file";
import { GET } from "./route";

// The shipped character, whatever the shell sets.
vi.stubEnv("OKAERI_CHARACTER", "");

describe("GET /api/character/background", () => {
  it("serves Stella's room, as the image it is", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    const body = new Uint8Array(await response.arrayBuffer());
    const file = readFileSync(
      join(process.cwd(), "characters", "stella", "room.webp"),
    );
    expect(body.byteLength).toBe(file.byteLength);
  });

  it("is not found for a character without a room", async () => {
    const response = await serveFile(undefined, "background");
    expect(response.status).toBe(404);
  });
});
