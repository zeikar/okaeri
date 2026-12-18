import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const conversations = vi.hoisted(() => ({
  entered: vi.fn(),
  left: vi.fn(),
}));
const closer = vi.hoisted(() => ({
  retryPending: vi.fn(async () => {}),
}));
vi.mock("../../../server/app", () => ({
  getApp: () => ({ conversations, closer }),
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
  it("handles entry and leaving", async () => {
    expect((await post({ event: "enter" })).status).toBe(200);
    expect(conversations.entered).toHaveBeenCalledTimes(1);
    expect(closer.retryPending).toHaveBeenCalledTimes(1);
    expect((await post({ event: "leave" })).status).toBe(200);
    expect(conversations.left).toHaveBeenCalledTimes(1);
  });

  it.each([{}, { event: "close" }, null])(
    "refuses %j with 400",
    async (body) => {
      expect((await post(body)).status).toBe(400);
      expect(conversations.entered).not.toHaveBeenCalled();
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
