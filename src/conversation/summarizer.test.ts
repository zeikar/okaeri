import type { LLMMessage } from "@charivo/core";
import { describe, expect, it, vi } from "vitest";

import type { Turn } from "../memory/types";
import { estimateTokens, truncateToTokens } from "../memory/tokens";
import {
  MAX_NEW_THREADS,
  SummaryReplyError,
  isCalendarDate,
  parseFinalReply,
  splitByTokens,
  summarizeSession,
} from "./summarizer";

const turn = (id: string, text: string, role: Turn["role"] = "user"): Turn => ({
  id,
  role,
  text,
  at: 1_700_000_000_000,
});

const IDS = new Map([
  ["h1", "thread-a"],
  ["h2", "thread-b"],
]);

describe("parseFinalReply", () => {
  it("reads the summary and threads, mapping aliases back", () => {
    expect(
      parseFinalReply(
        `<think>hmm</think>Sure:\n\`\`\`json\n{"summary": " 면접 얘기 ", "newThreads": [{"text": "금요일 면접", "date": "2026-12-25"}, {"text": "주말 영화"}], "resolvedThreads": ["H2", "h2"]}\n\`\`\``,
        IDS,
      ),
    ).toEqual({
      summary: "면접 얘기",
      opened: [
        { text: "금요일 면접", eventDate: "2026-12-25" },
        { text: "주말 영화", eventDate: null },
      ],
      resolved: ["thread-b"],
      requested: [],
      withdrawn: [],
    });
  });

  it("takes missing lists as empty, and keeps only the first few threads", () => {
    const many = Array.from({ length: MAX_NEW_THREADS + 2 }, (_, i) => ({
      text: `t${i}`,
    }));
    const parsed = parseFinalReply(
      JSON.stringify({ summary: "s", newThreads: many }),
      IDS,
    );
    expect(parsed.opened).toHaveLength(MAX_NEW_THREADS);
    expect(parsed.resolved).toEqual([]);
  });

  it.each([
    ["no JSON", "I can't do that"],
    ["no summary", '{"newThreads": []}'],
    ["an empty summary", '{"summary": "  "}'],
    [
      "a thread without text",
      '{"summary": "s", "newThreads": [{"date": null}]}',
    ],
    ["a list that isn't one", '{"summary": "s", "newThreads": "none"}'],
    ["reasoning cut off", '<think>{"summary": "s"}'],
  ])("refuses %s", (_label, reply) => {
    expect(() => parseFinalReply(reply, IDS)).toThrow(SummaryReplyError);
  });
});

describe("parseFinalReply: what small models get wrong", () => {
  it("takes a placeholder or unparseable date as none, and drops ids it wasn't shown", () => {
    expect(
      parseFinalReply(
        JSON.stringify({
          summary: "s",
          newThreads: [
            { text: "a", date: "YYYY-MM-DD" },
            { text: "b", date: "" },
            { text: "c", date: "Friday" },
            { text: "d", date: "2026-02-30" },
            { text: "e", date: null },
          ],
          resolvedThreads: ["h1", "h3", 7],
        }),
        IDS,
      ),
    ).toEqual({
      summary: "s",
      opened: ["a", "b", "c", "d", "e"].map((text) => ({
        text,
        eventDate: null,
      })),
      resolved: ["thread-a"],
      requested: [],
      withdrawn: [],
    });
  });

  it("drops a thread copied from the shape, with no words in it", () => {
    expect(
      parseFinalReply(
        '{"summary": "s", "newThreads": [{"text": "...", "date": "YYYY-MM-DD"}]}',
        IDS,
      ).opened,
    ).toEqual([]);
  });

  it("drops a copied example id when no thread was shown", () => {
    expect(
      parseFinalReply('{"summary": "s", "resolvedThreads": ["h1"]}', new Map())
        .resolved,
    ).toEqual([]);
  });
});

describe("truncateToTokens", () => {
  it("keeps the longest start within the budget", () => {
    expect(truncateToTokens("가나다라", 2)).toBe("가나");
    expect(truncateToTokens("abcdefgh", 1)).toBe("abcd");
    expect(truncateToTokens("short", 100)).toBe("short");
  });
});

describe("isCalendarDate", () => {
  it.each([
    ["2026-12-25", true],
    ["2028-02-29", true],
    ["2026-02-29", false],
    ["2026-13-01", false],
    ["26-12-25", false],
  ])("%s → %s", (value, expected) => {
    expect(isCalendarDate(value)).toBe(expected);
  });
});

describe("splitByTokens", () => {
  it("cuts between lines, never inside one, and keeps an oversize line alone", () => {
    const turns = [
      turn("a", "x".repeat(40)),
      turn("b", "x".repeat(40)),
      turn("c", "x".repeat(400)),
    ];
    // 40 chars = 10 tokens + 20 overhead = 30 per short line.
    expect(
      splitByTokens(turns, 60).map((part) => part.map((t) => t.id)),
    ).toEqual([["a", "b"], ["c"]]);
    expect(splitByTokens([], 60)).toEqual([]);
  });
});

describe("summarizeSession", () => {
  it("makes one call for a session that fits, with the lines and aliased threads", async () => {
    const prompts: LLMMessage[][] = [];
    const llm = {
      generateResponse: vi.fn(async (messages: LLMMessage[]) => {
        prompts.push(messages);
        return '{"summary": "ok", "resolvedThreads": ["h1"]}';
      }),
    };
    const result = await summarizeSession(
      llm,
      {
        turns: [turn("a", "hi"), turn("b", "hey", "assistant")],
        openThreads: [{ id: "thread-a", text: "interview", eventDate: null }],
      },
      { partTokens: 1_000, threadTokens: 500 },
    );
    expect(result).toEqual({
      summary: "ok",
      opened: [],
      resolved: ["thread-a"],
      requested: [],
      withdrawn: [],
    });
    expect(prompts).toHaveLength(1);
    const data = JSON.parse(prompts[0][1].content);
    expect(data.openThreads).toEqual([{ id: "h1", text: "interview" }]);
    expect(data.period).toEqual({
      from: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \w{3} \d{2}:\d{2}$/),
      to: expect.any(String),
    });
    expect(
      data.conversation.lines.map((l: { speaker: string }) => l.speaker),
    ).toEqual(["user", "character"]);
  });

  it("summarizes a long session in parts, then the parts", async () => {
    const prompts: LLMMessage[][] = [];
    const replies = ["part one", "part two", '{"summary": "whole"}'];
    const llm = {
      generateResponse: vi.fn(async (messages: LLMMessage[]) => {
        prompts.push(messages);
        return replies.shift()!;
      }),
    };
    const result = await summarizeSession(
      llm,
      {
        turns: [turn("a", "x".repeat(40)), turn("b", "x".repeat(40))],
        openThreads: [],
      },
      { partTokens: 40, threadTokens: 500 },
    );
    expect(result.summary).toBe("whole");
    expect(JSON.parse(prompts[2][1].content).conversation).toEqual({
      partSummaries: ["part one", "part two"],
    });
  });

  it("summarizes the part summaries again when they don't fit one call", async () => {
    const prompts: LLMMessage[][] = [];
    const llm = {
      generateResponse: vi.fn(async (messages: LLMMessage[]) => {
        prompts.push(messages);
        const data = JSON.parse(messages[1]!.content);
        if (data.openThreads) return '{"summary": "whole"}';
        // Long part summaries: each is cut to a third of the budget.
        return data.partSummaries ? "merged" : "x".repeat(400);
      }),
    };
    // 400 chars = 100 tokens + 20 overhead: one line per part of 120.
    const turns = Array.from({ length: 4 }, (_, i) =>
      turn(`t${i}`, "x".repeat(400)),
    );
    await summarizeSession(
      llm,
      { turns, openThreads: [] },
      { partTokens: 120, threadTokens: 500 },
    );
    // Four summaries of 40 tokens (+2) don't fit 120; groups of two do.
    const final = JSON.parse(prompts.at(-1)![1]!.content);
    expect(final.conversation).toEqual({ partSummaries: ["merged", "merged"] });
    const firstMerge = JSON.parse(prompts[4]![1]!.content);
    expect(firstMerge.partSummaries).toEqual([
      "x".repeat(160),
      "x".repeat(160),
    ]);
    expect(prompts).toHaveLength(4 + 2 + 1);
  });

  it("never drops a part: the longest a part summary can be still merges", async () => {
    const llm = {
      generateResponse: vi.fn(async (messages: LLMMessage[]) => {
        const data = JSON.parse(messages[1]!.content);
        if (data.openThreads) return JSON.stringify({ summary: "whole" });
        return "가".repeat(1_500);
      }),
    };
    const turns = Array.from({ length: 6 }, (_, i) =>
      turn(`t${i}`, "가".repeat(900)),
    );
    const result = await summarizeSession(
      llm,
      { turns, openThreads: [] },
      { partTokens: 957, threadTokens: 399 },
    );
    expect(result.summary).toBe("whole");
    const finalCall = llm.generateResponse.mock.calls.at(
      -1,
    )![0] as LLMMessage[];
    const final = JSON.parse(finalCall[1]!.content);
    expect(final.conversation.partSummaries.length).toBeGreaterThan(0);
    expect(
      estimateTokens(final.conversation.partSummaries.join("")),
    ).toBeLessThanOrEqual(957);
  });

  it("shows the newest threads that fit their budget", async () => {
    const llm = {
      generateResponse: vi.fn(async (_messages: LLMMessage[]) =>
        Promise.resolve('{"summary": "s"}'),
      ),
    };
    await summarizeSession(
      llm,
      {
        turns: [turn("a", "hi")],
        openThreads: [
          { id: "new", text: "x".repeat(40), eventDate: null },
          { id: "old", text: "x".repeat(40), eventDate: null },
        ],
      },
      // 40 chars = 10 tokens + 12 overhead: one fits in 30.
      { partTokens: 1_000, threadTokens: 30 },
    );
    const data = JSON.parse(llm.generateResponse.mock.calls[0]![0][1]!.content);
    expect(data.openThreads).toEqual([{ id: "h1", text: "x".repeat(40) }]);
  });

  it("fails on an empty part summary, before the final call", async () => {
    const llm = { generateResponse: vi.fn(async () => "<think>x</think>  ") };
    await expect(
      summarizeSession(
        llm,
        {
          turns: [turn("a", "x".repeat(40)), turn("b", "x".repeat(40))],
          openThreads: [],
        },
        { partTokens: 40, threadTokens: 500 },
      ),
    ).rejects.toThrow(SummaryReplyError);
    expect(llm.generateResponse).toHaveBeenCalledTimes(1);
  });

  it("passes the signal to every call", async () => {
    const signal = new AbortController().signal;
    const llm = {
      generateResponse: vi.fn(async () => '{"summary": "s"}'),
    };
    await summarizeSession(
      llm,
      { turns: [turn("a", "hi")], openThreads: [] },
      {
        partTokens: 1_000,
        threadTokens: 500,
        signal,
      },
    );
    expect(llm.generateResponse).toHaveBeenCalledWith(expect.any(Array), {
      signal,
    });
  });
});

describe("parseFinalReply: quotes a model didn't escape", () => {
  it("reads a summary that quotes the user", () => {
    expect(
      parseFinalReply(
        '{"summary": "wants to be called "boss" now", "newThreads": [{"text": "the "big" interview"}]}',
        new Map(),
      ),
    ).toEqual({
      summary: 'wants to be called "boss" now',
      opened: [{ text: 'the "big" interview', eventDate: null }],
      resolved: [],
      requested: [],
      withdrawn: [],
    });
  });
});

describe("standing requests", () => {
  const REQUEST_IDS = new Map([["r1", "request-a"]]);

  it("reads new requests as quoted, and maps withdrawn ones back", () => {
    expect(
      parseFinalReply(
        JSON.stringify({
          summary: "s",
          newRequests: [" 나를 보스라고 불러 ", "...", "나를 보스라고 불러"],
          withdrawnRequests: ["R1", "r2"],
        }),
        IDS,
        REQUEST_IDS,
      ),
    ).toMatchObject({
      requested: ["나를 보스라고 불러"],
      withdrawn: ["request-a"],
    });
  });

  it.each([
    ['{"summary": "s", "newRequests": "none"}'],
    ['{"summary": "s", "newRequests": [{"text": "x"}]}'],
    ['{"summary": "s", "withdrawnRequests": "r1"}'],
  ])("refuses %s", (reply) => {
    expect(() => parseFinalReply(reply, IDS, REQUEST_IDS)).toThrow(
      SummaryReplyError,
    );
  });

  it("shows the standing requests, aliased, before the threads in their budget", async () => {
    const llm = {
      generateResponse: vi.fn(async (_messages: LLMMessage[]) =>
        Promise.resolve('{"summary": "s", "withdrawnRequests": ["r1"]}'),
      ),
    };
    const result = await summarizeSession(
      llm,
      {
        turns: [turn("a", "hi")],
        openThreads: [{ id: "t", text: "x".repeat(40), eventDate: null }],
        requests: [{ id: "request-a", text: "x".repeat(40) }],
      },
      // Each costs 22: the request fits in its third of 66, the thread in
      // what is left.
      { partTokens: 1_000, threadTokens: 66 },
    );
    expect(result.withdrawn).toEqual(["request-a"]);
    const data = JSON.parse(llm.generateResponse.mock.calls[0]![0][1]!.content);
    expect(data.standingRequests).toEqual([{ id: "r1", text: "x".repeat(40) }]);
    expect(data.openThreads).toHaveLength(1);
  });
});
