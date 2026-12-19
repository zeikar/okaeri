import { readFileSync } from "node:fs";
import { join } from "node:path";

import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

import { serveCharacterFile } from "../serve-file";
import { GET } from "./route";

// The shipped character, whatever the shell sets.
vi.stubEnv("OKAERI_CHARACTER", "");

const request = (headers: Record<string, string> = {}) =>
  new NextRequest("http://127.0.0.1:3003/api/character/background", {
    headers,
  });

describe("GET /api/character/background", () => {
  it("serves Stella's room, as the image it is", async () => {
    const response = await GET(request({ host: "127.0.0.1:3003" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    const body = new Uint8Array(await response.arrayBuffer());
    const file = readFileSync(
      join(process.cwd(), "characters", "stella", "room.webp"),
    );
    expect(body.byteLength).toBe(file.byteLength);
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );

    // Asked again with the tag it was given, unchanged: not sent again.
    const again = await GET(
      request({
        host: "127.0.0.1:3003",
        "if-none-match": response.headers.get("etag")!,
      }),
    );
    expect(again.status).toBe(304);
  });

  it("is not found for a character without a room", async () => {
    const response = await serveCharacterFile(
      request({ host: "127.0.0.1:3003" }),
      undefined,
      "background",
    );
    expect(response.status).toBe(404);
  });

  it("refuses a page on another host", async () => {
    expect((await GET(request({ host: "evil.example:3003" }))).status).toBe(
      403,
    );
  });
});
