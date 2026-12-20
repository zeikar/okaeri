import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const conversations = vi.hoisted(() => ({
  left: vi.fn(),
}));
const speaking = vi.hoisted(() => ({
  enter: vi.fn(async (): Promise<string | null> => "greet"),
  returned: vi.fn(async (): Promise<string | null> => "back"),
  back: vi.fn(async (): Promise<string | null> => "noticed"),
  silence: vi.fn((): string | null => null),
}));
const lease = vi.hoisted(() => ({
  take: vi.fn((_tab: string, _takeOver?: boolean) => true),
  keep: vi.fn((_tab: string) => true),
  isLast: vi.fn((_tab: string) => true),
  release: vi.fn(),
}));
vi.mock("../../../server/app", () => ({
  getApp: () => ({ conversations, speaking, lease }),
}));

import { POST } from "./route";

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    new NextRequest("http://127.0.0.1:3003/api/visit", {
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

  it("takes the lease at an entry claim, and only keeps it on a renew", async () => {
    expect(
      await (await post({ event: "claim", takeOver: true })).json(),
    ).toEqual({
      success: true,
      held: true,
    });
    expect(lease.take).toHaveBeenLastCalledWith("tab-1", true);
    lease.keep.mockReturnValueOnce(false);
    expect(
      await (await post({ event: "renew", takeOver: true })).json(),
    ).toEqual({
      success: true,
      held: false,
    });
    expect(lease.take).toHaveBeenCalledTimes(1);
  });

  it("serves only the lease holder", async () => {
    lease.keep.mockReturnValue(false);
    const entry = await post({ event: "enter" });
    expect(entry.status).toBe(409);
    expect(await entry.json()).toMatchObject({ elsewhere: true });
    expect((await post({ event: "silence" })).status).toBe(409);
    expect(speaking.enter).not.toHaveBeenCalled();
    expect(lease.take).not.toHaveBeenCalled();
    lease.keep.mockReturnValue(true);
  });

  it("closes the visit on its tab's leave, and never for another tab", async () => {
    lease.isLast.mockReturnValueOnce(false);
    expect((await post({ event: "leave" })).status).toBe(200);
    expect(conversations.left).not.toHaveBeenCalled();
    expect(lease.release).not.toHaveBeenCalled();
    expect(lease.keep).not.toHaveBeenCalled(); // a leave never takes it

    await post({ event: "leave" });
    expect(conversations.left).toHaveBeenCalledTimes(1);
    expect(lease.release).toHaveBeenCalledWith("tab-1");
  });

  it.each([{}, { event: "close" }, { event: "enter", tab: "bad id!" }, null])(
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
