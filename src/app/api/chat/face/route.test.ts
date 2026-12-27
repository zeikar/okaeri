import { beforeEach, expect, it, vi } from "vitest";

const generate = vi.fn();
vi.mock("@charivo/server/openai", () => ({
  createOpenAILLMProvider: () => ({ generateResponse: generate }),
}));
const app = { visit: "tab-1", chats: new Map<string, AbortController>() };
vi.mock("../../../../server/app", () => ({ getApp: () => app }));

import { POST } from "./route";

const MESSAGES = [
  { role: "system", content: "Pick a face." },
  { role: "user", content: "왔네!" },
];

function post(tab = "tab-1", messages: unknown = MESSAGES) {
  return POST(
    new Request(`http://localhost/api/chat/face?tab=${tab}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages }),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("OKAERI_LLM_BASE_URL", "");
  app.chats.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

it("answers with what the model picked", async () => {
  generate.mockResolvedValue('{"expression": "smile"}');
  const response = await post();
  expect(await response.json()).toEqual({
    success: true,
    message: '{"expression": "smile"}',
  });
  expect(generate.mock.calls[0][0]).toEqual(MESSAGES);
  expect(app.chats.size).toBe(0);
});

it("serves only the page whose visit it is", async () => {
  expect((await post("tab-2")).status).toBe(409);
  expect((await post("tab-1", "no")).status).toBe(400);
  expect(generate).not.toHaveBeenCalled();
});

it("gives up on the last line's face for a new one, and at the visit's end", async () => {
  generate.mockImplementation(
    (_messages, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason)),
      ),
  );
  const first = post();
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
  const second = post();
  expect((await first).status).toBe(500);
  // As `endVisit` does.
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(2));
  for (const call of app.chats.values()) call.abort();
  expect((await second).status).toBe(500);
  expect(app.chats.size).toBe(0);
  expect(console.error).not.toHaveBeenCalled();
});

it("logs a failure without the provider's text", async () => {
  generate.mockRejectedValue(new TypeError("sk-secret"));
  expect((await post()).status).toBe(500);
  expect(vi.mocked(console.error).mock.calls.join()).toContain("TypeError");
  expect(vi.mocked(console.error).mock.calls.join()).not.toContain("sk-");
});
