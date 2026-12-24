import { beforeEach, describe, expect, it, vi } from "vitest";

const conversations = vi.hoisted(() => ({
  left: vi.fn(),
  settled: vi.fn(),
}));
const speaking = vi.hoisted(() => ({
  enter: vi.fn(
    async (_stillVisiting: () => boolean): Promise<string | null> => "greet",
  ),
  returned: vi.fn(
    async (_stillVisiting: () => boolean): Promise<string | null> => "back",
  ),
  back: vi.fn(
    async (_stillVisiting: () => boolean): Promise<string | null> => "noticed",
  ),
  silence: vi.fn((): string | null => null),
}));
const app = vi.hoisted(() => ({
  conversations,
  speaking: { ...speaking, settled: vi.fn() },
  visit: null as string | null,
  chats: new Map<string, AbortController>(),
}));
vi.mock("../../../server/app", () => ({ getApp: () => app }));

import { POST as settled } from "../chat/settled/route";
import { POST } from "./route";

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new Request("http://127.0.0.1:3003/api/visit", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(
        body !== null && typeof body === "object"
          ? { tab: "tab-1", ...body }
          : body,
      ),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  app.visit = "tab-1";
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

  it("answers the user seen back by the camera with her cue", async () => {
    expect(await (await post({ event: "back" })).json()).toEqual({
      success: true,
      cue: "noticed",
    });
    expect(speaking.back).toHaveBeenCalledTimes(1);
    expect(speaking.returned).not.toHaveBeenCalled();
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

  it.each(["enter", "return", "back", "silence"])(
    "refuses %s with 409 before any claim, and starts no visit",
    async (event) => {
      app.visit = null;
      expect((await post({ event })).status).toBe(409);
      expect(app.visit).toBeNull();
      expect(speaking.enter).not.toHaveBeenCalled();
      expect(speaking.returned).not.toHaveBeenCalled();
      expect(speaking.back).not.toHaveBeenCalled();
      expect(speaking.silence).not.toHaveBeenCalled();
    },
  );

  it("takes a second claim by the same page as the same visit", async () => {
    await post({ event: "claim" });
    await post({ event: "claim" });
    expect(conversations.left).not.toHaveBeenCalled();
    expect((await post({ event: "enter" })).status).toBe(200);
  });

  it("changes nothing for a page another one's claim replaced", async () => {
    expect((await post({ event: "claim", tab: "tab-2" })).status).toBe(200);
    expect((await post({ event: "leave" })).status).toBe(200);
    expect((await post({ event: "enter" })).status).toBe(409);
    expect((await post({ event: "silence" })).status).toBe(409);
    const report = await settled(
      new Request("http://127.0.0.1:3003/api/chat/settled", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tab: "tab-1", inputId: "u", heard: true }),
      }),
    );
    expect(report.status).toBe(409);
    expect(app.visit).toBe("tab-2");
    expect(conversations.left).not.toHaveBeenCalled();
    expect(conversations.settled).not.toHaveBeenCalled();
    expect(speaking.enter).not.toHaveBeenCalled();
    expect(speaking.silence).not.toHaveBeenCalled();
  });

  it("refuses what arrives after the page left", async () => {
    await post({ event: "leave" });
    expect((await post({ event: "enter" })).status).toBe(409);
    expect((await post({ event: "leave" })).status).toBe(200);
    expect(conversations.left).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["enter", speaking.enter],
    ["return", speaking.returned],
    ["back", speaking.back],
  ])("lets a waiting %s see its visit end", async (event, moment) => {
    await post({ event });
    const stillVisiting = moment.mock.calls[0]![0];
    expect(stillVisiting()).toBe(true);
    await post({ event: "leave" });
    expect(stillVisiting()).toBe(false);
  });

  it.each([{}, { event: "close" }, { event: "enter", tab: "bad id!" }, null])(
    "refuses %j with 400",
    async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(speaking.enter).not.toHaveBeenCalled();
      expect(conversations.left).not.toHaveBeenCalled();
    },
  );
});
