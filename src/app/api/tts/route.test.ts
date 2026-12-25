import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHAT_REPLY_MAX_CHARS } from "../chat-limits";
import { POST } from "./route";

const voice = vi.hoisted(() => ({ voiceReady: vi.fn(), speakLine: vi.fn() }));
vi.mock("../../../server/voice", () => voice);

function post(
  body: unknown,
  headers: Record<string, string> = { "content-type": "application/json" },
) {
  return POST(
    new Request("http://127.0.0.1:3003/api/tts", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  voice.voiceReady.mockReset().mockReturnValue(true);
  voice.speakLine
    .mockReset()
    .mockImplementation(() => new Response("pcm-bytes").body);
});

describe("POST /api/tts", () => {
  it("streams her PCM under the label the remote player reads", async () => {
    const response = await post({ text: " Hello! ", voice: "x", speed: 9 });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "audio/pcm; rate=44100; channels=1",
    );
    expect(await response.text()).toBe("pcm-bytes");
    expect(voice.speakLine).toHaveBeenCalledWith("Hello!");
  });

  it.each([
    ["empty", { text: "" }],
    ["blank", { text: " \n" }],
    ["missing", {}],
    ["not a string", { text: 5 }],
    ["too long", { text: "a".repeat(CHAT_REPLY_MAX_CHARS + 1) }],
    ["null", null],
    ["not JSON", "{"],
  ])("refuses a text that is %s", async (_, body) => {
    expect((await post(body)).status).toBe(400);
    expect(voice.voiceReady).not.toHaveBeenCalled();
  });

  it("refuses a caller with 415", async () => {
    const headers = { "content-type": "text/plain" };
    expect((await post({ text: "Hi" }, headers)).status).toBe(415);
    expect(voice.voiceReady).not.toHaveBeenCalled();
  });

  it("answers 503 until her voice is downloaded", async () => {
    voice.voiceReady.mockReturnValue(false);
    expect((await post({ text: "Hi" })).status).toBe(503);
    expect(voice.speakLine).not.toHaveBeenCalled();
  });
});
