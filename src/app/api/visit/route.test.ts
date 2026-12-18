import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const conversations = vi.hoisted(() => ({
  left: vi.fn(),
}));
const speaking = vi.hoisted(() => ({
  enter: vi.fn(async (): Promise<string | null> => "greet"),
  returned: vi.fn(async (): Promise<string | null> => "back"),
  silence: vi.fn((): string | null => null),
}));
vi.mock("../../../server/app", () => ({
  getApp: () => ({ conversations, speaking }),
}));

import { POST } from "./route";

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new NextRequest("http://127.0.0.1:3003/api/visit", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/visit", () => {
  it("answers entry with her cue, and handles leaving", async () => {
    const entry = await post({ event: "enter" });
    expect(entry.status).toBe(200);
    expect(await entry.json()).toEqual({ success: true, cue: "greet" });
    speaking.enter.mockResolvedValueOnce(null);
    expect(await (await post({ event: "enter" })).json()).toEqual({
      success: true,
      cue: null,
    });
    expect((await post({ event: "leave" })).status).toBe(200);
    expect(conversations.left).toHaveBeenCalledTimes(1);
  });

  it("answers a tab come back to and a silence with her cue", async () => {
    expect(await (await post({ event: "return" })).json()).toEqual({
      success: true,
      cue: "back",
    });
    expect(await (await post({ event: "silence" })).json()).toEqual({
      success: true,
      cue: null,
    });
    expect(speaking.returned).toHaveBeenCalledTimes(1);
    expect(speaking.silence).toHaveBeenCalledTimes(1);
  });

  it.each([{}, { event: "close" }, null])(
    "refuses %j with 400",
    async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(speaking.enter).not.toHaveBeenCalled();
      expect(conversations.left).not.toHaveBeenCalled();
    },
  );

  it("refuses another origin", async () => {
    const response = await post(
      { event: "leave" },
      { origin: "https://evil.example" },
    );
    expect(response.status).toBe(403);
    expect(conversations.left).not.toHaveBeenCalled();
  });
});
