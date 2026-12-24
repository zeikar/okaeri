import { beforeEach, describe, expect, it, vi } from "vitest";

const conversations = vi.hoisted(() => ({
  settled: vi.fn(() => true),
}));
const speaking = vi.hoisted(() => ({ settled: vi.fn() }));
const app = vi.hoisted(() => ({
  conversations,
  speaking,
  visit: "tab-1" as string | null,
  chats: new Map<string, AbortController>(),
}));
vi.mock("../../../../server/app", () => ({ getApp: () => app }));

import { POST } from "./route";

function post(body: unknown, contentType = "application/json") {
  return POST(
    new Request("http://127.0.0.1:3003/api/chat/settled", {
      method: "POST",
      headers: { "content-type": contentType },
      // From the page whose visit it is, unless a test says otherwise.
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
  app.chats.clear();
});

describe("POST /api/chat/settled", () => {
  it("passes the report on", async () => {
    expect((await post({ inputId: "user-1-1", heard: true })).status).toBe(200);
    expect(conversations.settled).toHaveBeenCalledWith("user-1-1", true);
    // Whether her line was kept decides whether the thread she raised closes.
    expect(speaking.settled).toHaveBeenCalledWith("user-1-1", true);
  });

  it.each([
    ["stops the model on an unheard one", false],
    ["leaves it working on a heard one", true],
  ])("%s", async (_label, heard) => {
    const [mine, other] = [new AbortController(), new AbortController()];
    app.chats.set("user-1-1", mine).set("user-1-2", other);
    expect((await post({ inputId: "user-1-1", heard })).status).toBe(200);
    expect(mine.signal.aborted).toBe(!heard);
    expect(other.signal.aborted).toBe(false);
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

  it("refuses a report with no tab, and one from a page that isn't the visit", async () => {
    expect(
      (await post({ inputId: "u", heard: true, tab: undefined })).status,
    ).toBe(400);
    for (const visit of ["tab-2", null]) {
      app.visit = visit;
      expect((await post({ inputId: "u", heard: true })).status).toBe(409);
    }
    expect(conversations.settled).not.toHaveBeenCalled();
  });
});
