import type { LLMUsage } from "@charivo/core";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHAT_REPLY_MAX_CHARS, TOOL_CALLS_PER_ROUND } from "../chat-limits";

const generate = vi.fn();
const configs: Record<string, unknown>[] = [];
let openaiLogAtCreate: string | undefined;
vi.mock("@charivo/server/openai", () => ({
  createOpenAILLMProvider: (config: Record<string, unknown>) => {
    configs.push(config);
    openaiLogAtCreate = process.env.OPENAI_LOG;
    return { generateResponseWithTools: generate };
  },
}));

import { POST } from "./route";

function post(
  headers: Record<string, string>,
  body: unknown = { messages: [{ role: "user", content: "hi" }] },
) {
  return POST(
    new NextRequest("http://127.0.0.1:3003/api/chat", {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const JSON_HEADERS = { "content-type": "application/json" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  configs.length = 0;
  openaiLogAtCreate = undefined;
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  generate.mockResolvedValue({ content: "Hello!" });
});

describe("POST /api/chat: caller checks", () => {
  it.each(["text/plain", "application/x-www-form-urlencoded", ""])(
    "rejects content type %j with 415 before reading the body",
    async (contentType) => {
      const response = await post(
        contentType ? { "content-type": contentType } : {},
      );
      expect(response.status).toBe(415);
      expect(generate).not.toHaveBeenCalled();
    },
  );

  it.each(["https://evil.example", "http://127.0.0.1:3000", "null"])(
    "rejects origin %s with 403",
    async (origin) => {
      const response = await post({ ...JSON_HEADERS, origin });
      expect(response.status).toBe(403);
      expect(generate).not.toHaveBeenCalled();
    },
  );

  it.each<Record<string, string>>([
    {},
    { origin: "http://127.0.0.1:3003" },
    { origin: "http://localhost:3003" },
  ])("accepts JSON from %j", async (extra) => {
    const response = await post({
      "content-type": "application/json; charset=utf-8",
      ...extra,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ message: "Hello!" });
  });
});

describe("POST /api/chat: the provider", () => {
  it("builds the OpenAI provider with the model pinned and reasoning off", async () => {
    await post(JSON_HEADERS);
    expect(configs).toEqual([
      {
        apiKey: "test-key",
        model: "gpt-5.6-terra",
        reasoningEffort: "none",
        onUsage: expect.any(Function),
      },
    ]);
  });

  it("passes an omitted tools key to the provider as an empty list", async () => {
    await post(JSON_HEADERS);
    expect(generate).toHaveBeenCalledWith(
      [{ role: "user", content: "hi" }],
      [],
    );
  });

  it("forces OPENAI_LOG off before the provider is built", async () => {
    vi.stubEnv("OPENAI_LOG", "debug");
    await post(JSON_HEADERS);
    expect(openaiLogAtCreate).toBe("off");
  });

  it("answers 500 without a provider call when the key is missing", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await post(JSON_HEADERS);
    expect(response.status).toBe(500);
    expect(configs).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
  });
});

describe("POST /api/chat: reply bound", () => {
  it("truncates an over-budget reply and trims tool calls", async () => {
    const calls = Array.from({ length: 6 }, (_, i) => ({
      id: `c${i}`,
      name: "setExpression",
      arguments: {},
    }));
    generate.mockResolvedValue({
      content: "Word. ".repeat(CHAT_REPLY_MAX_CHARS),
      toolCalls: calls,
    });

    const body = await (await post(JSON_HEADERS)).json();

    expect(body.message.length).toBeLessThanOrEqual(CHAT_REPLY_MAX_CHARS);
    expect(body.message.endsWith("Word.")).toBe(true);
    expect(body.toolCalls).toEqual(calls.slice(0, TOOL_CALLS_PER_ROUND));
  });
});

describe("POST /api/chat: errors", () => {
  it("never leaks a provider error's text, only its numeric status", async () => {
    const fakeKey = "sk-fake-secret-key-123";
    vi.stubEnv("OPENAI_API_KEY", fakeKey);
    const cause = Object.assign(new Error(`Incorrect API key ${fakeKey}`), {
      status: 401,
    });
    generate.mockRejectedValue(
      new Error(`Provider failed: ${fakeKey}`, { cause }),
    );
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnLog = vi.spyOn(console, "warn").mockImplementation(() => {});
    const infoLog = vi.spyOn(console, "log").mockImplementation(() => {});

    const response = await post(JSON_HEADERS);
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toEqual({ error: "Failed to generate response" });
    expect(text).not.toContain(fakeKey);
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(String(errorLog.mock.calls[0][0])).toContain("401");
    for (const spy of [errorLog, warnLog, infoLog]) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(fakeKey);
      for (const call of spy.mock.calls) {
        for (const arg of call) expect(typeof arg).toBe("string");
      }
    }
  });
});

describe("POST /api/chat: usage log", () => {
  it("logs each request and the running total", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await post(JSON_HEADERS);
      const onUsage = configs[0]!.onUsage as (usage: LLMUsage) => void;
      onUsage({ model: "m", inputTokens: 100, outputTokens: 20 });
      onUsage({
        model: "m",
        inputTokens: 50,
        outputTokens: 5,
        cachedInputTokens: 40,
      });

      const lines = log.mock.calls.map(([line]) => String(line));
      expect(lines[0]).toContain("m 100 in + 20 out = 120 tokens");
      expect(lines[1]).toContain("m 50 in (40 cached) + 5 out = 55 tokens");
      const totals = lines.map((line) =>
        Number(/\((\d+) in total\)/.exec(line)![1]),
      );
      expect(totals[1]! - totals[0]!).toBe(55);
    } finally {
      log.mockRestore();
    }
  });
});
