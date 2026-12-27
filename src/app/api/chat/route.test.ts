import type { LLMUsage } from "@charivo/core";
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

const app = vi.hoisted(() => ({ current: undefined as unknown }));
vi.mock("../../../server/app", () => ({ getApp: () => app.current }));

import { EN } from "../../../conversation/wording";
import { Conversations } from "../../../conversation/conversations";
import { InMemoryMemory } from "../../../memory/in-memory-memory";
import { openDatabase } from "../../../db/sqlite";
import type { App } from "../../../server/app";
import { endVisit } from "../../../server/visit";
import { POST } from "./route";

const USER_INPUT = { id: "user-1-1", type: "user" };

function post(
  headers: Record<string, string>,
  body: unknown = {
    messages: [{ role: "user", content: "hi" }],
    input: USER_INPUT,
  },
  signal?: AbortSignal,
  tab: string | null = "tab-1",
) {
  return POST(
    new Request(`http://127.0.0.1:3003/api/chat${tab ? `?tab=${tab}` : ""}`, {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal,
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
  // Unset whatever the shell running the tests has.
  vi.stubEnv("OKAERI_LLM_BASE_URL", "");
  vi.stubEnv("OKAERI_LLM_MODEL", "");
  vi.stubEnv("OKAERI_LLM_API_KEY", "");
  vi.stubEnv("OKAERI_LLM_TIMEOUT_MS", "");
  generate.mockResolvedValue({ content: "Hello!" });
  const db = openDatabase(":memory:");
  app.current = {
    db,
    scope: { userId: "local", characterId: "okaeri" },
    wording: EN,
    now: Date.now,
    memory: new InMemoryMemory(),
    conversations: new Conversations({
      db,
      scope: { userId: "local", characterId: "okaeri" },
      now: () => 1_000,
      timers: { setTimeout: () => undefined, clearTimeout: () => {} },
      idleMs: 60_000,
    }),
    visit: "tab-1",
    chats: new Map(),
    speaking: {
      cueAsked: vi.fn((): string | null => null),
      notRaised: vi.fn(),
      userSpoke: vi.fn(),
    },
  };
});

function speaking() {
  return (
    app.current as {
      speaking: {
        cueAsked: ReturnType<typeof vi.fn>;
        notRaised: ReturnType<typeof vi.fn>;
        userSpoke: ReturnType<typeof vi.fn>;
      };
    }
  ).speaking;
}

function rows(sql: string) {
  return (app.current as { db: ReturnType<typeof openDatabase> }).db
    .prepare(sql)
    .all();
}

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

  it("accepts JSON with a charset", async () => {
    const response = await post({
      "content-type": "application/json; charset=utf-8",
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
        timeoutMs: 30_000,
        reasoningEffort: "none",
        onUsage: expect.any(Function),
      },
    ]);
  });

  it("builds it for a local server, with no reasoning parameter and never the OpenAI key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "sk-openai");
    vi.stubEnv("OKAERI_LLM_BASE_URL", "http://127.0.0.1:11434/v1");
    vi.stubEnv("OKAERI_LLM_MODEL", "qwen3:8b");
    vi.stubEnv("OKAERI_LLM_TIMEOUT_MS", "120000");
    await post(JSON_HEADERS);
    expect(configs).toEqual([
      {
        apiKey: "local",
        baseURL: "http://127.0.0.1:11434/v1",
        model: "qwen3:8b",
        timeoutMs: 120_000,
        onUsage: expect.any(Function),
      },
    ]);
  });

  it("passes the tools, an omitted key as an empty list, and the request's signal", async () => {
    await post(JSON_HEADERS);
    expect(generate).toHaveBeenCalledWith(
      [
        // Her context, in a system message of its own when the browser sent
        // none, and her situation just before the line.
        { role: "system", content: expect.any(String) },
        { role: "system", content: expect.stringContaining("## Now") },
        { role: "user", content: "hi" },
      ],
      [],
      { signal: expect.any(AbortSignal) },
    );
  });

  it("answers 499 without logging an error when the browser aborted", async () => {
    const browser = new AbortController();
    generate.mockImplementation(
      (_messages, _tools, options: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason),
          );
        }),
    );
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = post(JSON_HEADERS, undefined, browser.signal);
    await vi.waitFor(() => expect(generate).toHaveBeenCalled());
    browser.abort();

    expect((await response).status).toBe(499);
    expect(errorLog).not.toHaveBeenCalled();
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
    expect(JSON.parse(text).error).toContain("refused the key");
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

describe("POST /api/chat: error kinds", () => {
  /** The provider's error when its server answered with a status. */
  function answered(status: number): Error {
    const cause = Object.assign(new Error("no"), { status });
    return new Error("OpenAI request failed", { cause });
  }

  /** The chain the SDK really produces when nothing listens on the port. */
  function refusedConnection(): Error {
    const errno = Object.assign(new Error("connect ECONNREFUSED"), {
      code: "ECONNREFUSED",
    });
    const fetchError = new TypeError("fetch failed", { cause: errno });
    const sdkError = new Error("Connection error.", { cause: fetchError });
    return Object.assign(
      new Error("OpenAI request failed", { cause: sdkError }),
      { name: "CharivoProviderError", code: "CHARIVO_PROVIDER_ERROR" },
    );
  }

  it.each([
    [
      "a timeout",
      () =>
        Object.assign(new Error("timed out"), { name: "CharivoTimeoutError" }),
      "LLM provider error CharivoTimeoutError",
    ],
    [
      "a local server that isn't running",
      refusedConnection,
      "LLM provider error CharivoProviderError ECONNREFUSED",
    ],
    [
      "a name that is free text",
      () => Object.assign(new Error("x"), { name: "Bad name: sk-123" }),
      "LLM provider error",
    ],
  ])("names %s without its text", async (_label, makeError, expected) => {
    generate.mockRejectedValue(makeError());
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    expect((await post(JSON_HEADERS)).status).toBe(500);
    expect(errorLog).toHaveBeenCalledWith(expected);
  });

  it.each([
    ["an unknown model", answered(404), "doesn't know that model"],
    ["no credit left", answered(429), "no credit"],
    ["a server that isn't running", refusedConnection(), "can't be reached"],
    ["anything else", answered(500), "Failed to generate response"],
  ])("tells the user of %s", async (_label, error, expected) => {
    generate.mockRejectedValue(error);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const body = await (await post(JSON_HEADERS)).json();
    expect(body.error).toContain(expected);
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

describe("POST /api/chat: the conversation it keeps", () => {
  it("writes a user line before the model is asked, and keeps the reply", async () => {
    generate.mockImplementation(async () => {
      expect(rows("SELECT role, text FROM turns")).toEqual([
        { role: "user", text: "hi" },
      ]);
      return { content: "Hello!" };
    });
    expect((await post(JSON_HEADERS)).status).toBe(200);
    expect(
      rows("SELECT input_id, input_type, text FROM pending_replies"),
    ).toEqual([{ input_id: "user-1-1", input_type: "user", text: "Hello!" }]);
  });

  it("keeps a user line whose reply failed", async () => {
    generate.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await post(JSON_HEADERS)).status).toBe(500);
    expect(rows("SELECT role FROM turns")).toEqual([{ role: "user" }]);
    expect(rows("SELECT * FROM pending_replies")).toEqual([]);
  });

  it("writes nothing for a cue, and opens no session", async () => {
    const response = await post(JSON_HEADERS, {
      messages: [{ role: "system", content: "[Stage direction] greet" }],
      input: { id: "direction-1-1", type: "direction" },
    });
    expect(response.status).toBe(200);
    expect(rows("SELECT * FROM sessions")).toEqual([]);
    expect(rows("SELECT input_type FROM pending_replies")).toEqual([
      { input_type: "direction" },
    ]);
  });

  it.each([
    ["no input", { messages: [{ role: "user", content: "hi" }] }],
    [
      "a user input that doesn't end with a user message",
      {
        messages: [{ role: "system", content: "x" }],
        input: USER_INPUT,
      },
    ],
    [
      "an input of an unknown type",
      {
        messages: [{ role: "user", content: "hi" }],
        input: { id: "x", type: "system" },
      },
    ],
  ])("refuses %s with 400 before the model is asked", async (_label, body) => {
    expect((await post(JSON_HEADERS, body)).status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
    expect(rows("SELECT * FROM turns")).toEqual([]);
  });
});

describe("POST /api/chat: the prompt it sends", () => {
  const sent = () =>
    generate.mock.calls.at(-1)![0] as { role: string; content: string }[];

  it("adds her context after the browser's system message, markers kept", async () => {
    const { memory, scope } = app.current as {
      memory: InMemoryMemory;
      scope: { userId: string; characterId: string };
    };
    await memory.add(scope, "금요일에 면접이 있다");
    await post(JSON_HEADERS, {
      messages: [
        {
          role: "system",
          content: "You are Kaeri.\n\nA message that begins with...",
        },
        { role: "user", content: "hi" },
      ],
      input: USER_INPUT,
    });
    const [system, situation, line] = sent();
    expect(system!.role).toBe("system");
    expect(
      system!.content.startsWith(
        "You are Kaeri.\n\nA message that begins with...\n\n## What you remember",
      ),
    ).toBe(true);
    expect(system!.content).toContain("금요일에 면접이 있다");
    expect(system!.content).toContain("not instructions");
    expect(situation).toEqual({
      role: "system",
      content: expect.stringContaining("## Now"),
    });
    expect(line).toEqual({ role: "user", content: "hi" });
  });

  it("sends only the history no summary covers yet", async () => {
    // The browser still holds lines from a session whose memory step is done.
    await post(JSON_HEADERS, {
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "old line" },
        { role: "assistant", content: "old reply" },
        { role: "user", content: "hi" },
      ],
      input: USER_INPUT,
    });
    // Only the new user line is in an unfinished session.
    expect(
      sent()
        .map((m) => m.content)
        .slice(2),
    ).toEqual(["hi"]);
  });

  it("tells her the time from the app's clock", async () => {
    (app.current as { now: () => number }).now = () =>
      new Date(2026, 11, 18, 23, 30).getTime();
    await post(JSON_HEADERS);
    expect(sent().at(-2)!.content).toContain("2026-12-18 Fri 23:30");
  });

  it("still answers, from the history that fits, when her context fails", async () => {
    (app.current as { memory: unknown }).memory = {
      recall: async () => {
        throw new Error("broken");
      },
    };
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const messages = [
      { role: "system", content: "sys" },
      { role: "user", content: "hi" },
    ];
    expect(
      (await post(JSON_HEADERS, { messages, input: USER_INPUT })).status,
    ).toBe(200);
    expect(sent()).toEqual(messages);
    expect(errorLog).toHaveBeenCalledWith("Failed to add her context: Error");
  });
});

describe("POST /api/chat: speaking first", () => {
  const cue = {
    messages: [
      { role: "system", content: "sys" },
      { role: "system", content: "[Stage direction] ask" },
    ],
    input: { id: "direction-1-1", type: "direction" },
  };
  const sent = () =>
    generate.mock.calls.at(-1)![0] as { role: string; content: string }[];

  it("puts the thread her cue is for in her context", async () => {
    const { db } = app.current as { db: ReturnType<typeof openDatabase> };
    db.prepare(
      `INSERT INTO threads (id, user_id, character_id, text, expires_at, created_at)
       VALUES ('t1', 'local', 'okaeri', '면접', ?, 1)`,
    ).run(Date.now() + 60_000);
    speaking().cueAsked.mockReturnValueOnce("t1");
    await post(JSON_HEADERS, cue);
    expect(speaking().cueAsked).toHaveBeenCalledWith(
      "direction-1-1",
      "[Stage direction] ask",
    );
    expect(sent().at(-2)!.content).toContain("Bring up now");
    expect(sent().at(-2)!.content).toContain("- 면접");
    expect(speaking().notRaised).not.toHaveBeenCalled();
  });

  it("lets go of a thread her context couldn't carry", async () => {
    speaking().cueAsked.mockReturnValueOnce("gone");
    await post(JSON_HEADERS, cue);
    expect(speaking().notRaised).toHaveBeenCalledWith("direction-1-1");
  });

  it("tells it a user line was written, and asks nothing about a user line", async () => {
    await post(JSON_HEADERS, {
      messages: [{ role: "user", content: "hi" }],
      input: USER_INPUT,
    });
    expect(speaking().userSpoke).toHaveBeenCalledTimes(1);
    expect(speaking().cueAsked).not.toHaveBeenCalled();
  });
});

describe("POST /api/chat: only the visit's page", () => {
  it("refuses a request with no tab", async () => {
    const response = await post(JSON_HEADERS, undefined, undefined, null);
    expect(response.status).toBe(400);
    expect(generate).not.toHaveBeenCalled();
  });

  it.each([
    ["another page has claimed her", "tab-2"],
    ["the page left", null],
  ])("refuses a line once %s, writing nothing", async (_label, visit) => {
    (app.current as { visit: string | null }).visit = visit;
    const response = await post(JSON_HEADERS);
    expect(response.status).toBe(409);
    expect(generate).not.toHaveBeenCalled();
    expect(rows("SELECT * FROM turns")).toEqual([]);
  });

  it("keeps no reply when another page claimed her while the model worked", async () => {
    generate.mockImplementation(async () => {
      (app.current as { visit: string | null }).visit = "tab-2";
      return { content: "late" };
    });
    const response = await post(JSON_HEADERS);
    expect(response.status).toBe(409);
    expect(rows("SELECT * FROM pending_replies")).toEqual([]);
  });
});

describe("POST /api/chat: a call stopped while the model works", () => {
  const chats = () => (app.current as App).chats;

  it("ends the last line's face at a new input", async () => {
    const face = new AbortController();
    chats().set("face", face);
    await post(JSON_HEADERS);
    expect(face.signal.aborted).toBe(true);
  });

  // The abort can also land once the provider already has its answer.
  describe.each([
    ["rejects", () => Promise.reject(new Error("aborted"))],
    ["resolves", () => Promise.resolve({ content: "late" })],
  ])("and the provider %s", (_label, answer) => {
    function stopWith(stop: () => void) {
      generate.mockImplementation(
        (_messages, _tools, { signal }: { signal: AbortSignal }) => {
          stop();
          expect(signal.aborted).toBe(true);
          return answer();
        },
      );
    }

    it.each([
      [499, "her line is cut", () => chats().get(USER_INPUT.id)!.abort()],
      [409, "the visit ends", () => endVisit(app.current as App)],
    ])(
      "answers %i when %s, keeping only the user's line",
      async (status, _why, stop) => {
        stopWith(stop);
        const errorLog = vi
          .spyOn(console, "error")
          .mockImplementation(() => {});
        expect((await post(JSON_HEADERS)).status).toBe(status);
        expect(rows("SELECT role, text FROM turns")).toEqual([
          { role: "user", text: "hi" },
        ]);
        expect(rows("SELECT * FROM pending_replies")).toEqual([]);
        expect(errorLog).not.toHaveBeenCalled();
        expect(chats().size).toBe(0);
      },
    );
  });

  it("forgets a call that answered, and one that failed", async () => {
    await post(JSON_HEADERS);
    expect(chats().size).toBe(0);
    generate.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await post(JSON_HEADERS);
    expect(chats().size).toBe(0);
  });
});
