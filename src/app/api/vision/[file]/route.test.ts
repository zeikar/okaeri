import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { GET } from "./route";

const get = (file: string, host = "127.0.0.1:3003") =>
  GET(
    new NextRequest(`http://127.0.0.1:3003/api/vision/${file}`, {
      headers: { host },
    }),
    { params: Promise.resolve({ file }) },
  );

describe("GET /api/vision/[file]", () => {
  it.each([
    ["vision_wasm_internal.js", "text/javascript"],
    ["vision_wasm_internal.wasm", "application/wasm"],
    ["blaze_face_short_range.tflite", "application/octet-stream"],
  ])("serves %s from this machine", async (file, type) => {
    const response = await get(file);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(type);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  });

  it.each(["../../package.json", "toString", "vision_wasm_module_internal.js"])(
    "serves nothing else: %s",
    async (file) => {
      expect((await get(file)).status).toBe(404);
    },
  );

  it("refuses a page on another host", async () => {
    expect((await get("vision_wasm_internal.js", "evil.example")).status).toBe(
      403,
    );
  });
});
