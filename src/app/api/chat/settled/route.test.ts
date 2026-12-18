import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const conversations = vi.hoisted(() => ({
  settled: vi.fn(() => true),
}));
const speaking = vi.hoisted(() => ({ settled: vi.fn() }));
vi.mock("../../../../server/app", () => ({
  getApp: () => ({ conversations, speaking }),
}));

import { POST } from "./route";

function post(body: unknown, contentType = "application/json") {
  return POST(
    new NextRequest("http://127.0.0.1:3003/api/chat/settled", {
      method: "POST",
      headers: { "content-type": contentType },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/chat/settled", () => {
  it("passes the report on", async () => {
    expect((await post({ inputId: "user-1-1", heard: true })).status).toBe(200);
    expect(conversations.settled).toHaveBeenCalledWith("user-1-1", true);
    // Whether her line was kept decides whether the thread she raised closes.
    expect(speaking.settled).toHaveBeenCalledWith("user-1-1", true);
  });

  it.each([
    {},
    { inputId: "", heard: true },
    { inputId: "x".repeat(129), heard: true },
    { inputId: "user-1-1", heard: "yes" },
    null,
  ])("refuses %j with 400", async (body) => {
    expect((await post(body)).status).toBe(400);
    expect(conversations.settled).not.toHaveBeenCalled();
  });

  it("refuses a body that isn't JSON by content type", async () => {
    expect(
      (await post({ inputId: "a", heard: true }, "text/plain")).status,
    ).toBe(415);
  });

  it("answers 500 without the error's text when the write fails", async () => {
    conversations.settled.mockImplementation(() => {
      throw new Error("SQLITE_BUSY with words in it");
    });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post({ inputId: "a", heard: true })).status).toBe(500);
    expect(errorLog).toHaveBeenCalledWith("Failed to write her line: Error");
  });
});
