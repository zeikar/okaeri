import { describe, expect, it, vi } from "vitest";

// Each handler answers with its own name, so a mistaken row shows.
const named = vi.hoisted(() => (method: string, name: string) => ({
  [method]: async () => new Response(name),
}));
vi.mock("../app/api/character/route", () => named("GET", "character"));
vi.mock("../app/api/character/background/route", () =>
  named("GET", "character/background"),
);
vi.mock("../app/api/character/model/route", () =>
  named("GET", "character/model"),
);
vi.mock("../app/api/chat/route", () => named("POST", "chat"));
vi.mock("../app/api/chat/settled/route", () => named("POST", "chat/settled"));
vi.mock("../app/api/memory/route", () => named("POST", "memory"));
vi.mock("../app/api/settings/route", () => named("POST", "settings"));
vi.mock("../app/api/tts/route", () => named("POST", "tts"));
vi.mock("../app/api/update/route", () => ({
  ...named("GET", "update"),
  ...named("POST", "update/install"),
}));
vi.mock("../app/api/vision/[file]/route", () => named("GET", "vision"));
vi.mock("../app/api/visit/route", () => named("POST", "visit"));
vi.mock("../app/api/weather/route", () => named("GET", "weather"));

import { handleApi } from "./routes";

const ask = (method: string, path: string) =>
  handleApi(new Request(`app://okaeri${path}`, { method }));

describe("handleApi", () => {
  it.each([
    ["GET", "/api/character", "character"],
    ["GET", "/api/character/background", "character/background"],
    ["GET", "/api/character/model", "character/model"],
    ["POST", "/api/chat?tab=t1", "chat"],
    ["POST", "/api/chat/settled", "chat/settled"],
    ["POST", "/api/memory", "memory"],
    ["POST", "/api/settings", "settings"],
    ["POST", "/api/tts", "tts"],
    ["GET", "/api/vision/vision_wasm_internal.js", "vision"],
    ["GET", "/api/vision/blaze_face_short_range.tflite", "vision"],
    ["GET", "/api/update", "update"],
    ["POST", "/api/update", "update/install"],
    ["POST", "/api/visit", "visit"],
    ["GET", "/api/weather", "weather"],
  ])("sends %s %s to its route", async (method, path, name) => {
    expect(await (await ask(method, path))?.text()).toBe(name);
  });

  it.each([
    ["GET", "/"],
    ["GET", "/api/chat-limits.ts"],
    ["GET", "/api/nothing"],
    ["GET", "/api/chat"],
  ])("has no route for %s %s", (method, path) => {
    expect(ask(method, path)).toBeNull();
  });
});
