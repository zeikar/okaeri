import { describe, expect, it, vi } from "vitest";

import type { ExtractionInput } from "./extractor";
import {
  buildExtractionPrompt,
  createLLMExtractor,
  ExtractorReplyError,
  parseExtractorReply,
} from "./llm-extractor";

const input: ExtractionInput = {
  turns: [
    {
      id: "u2",
      role: "user",
      text: "면접 금요일이야",
      at: new Date(2026, 11, 16, 21, 5).getTime(),
    },
  ],
  context: [
    {
      id: "a1",
      role: "assistant",
      text: "요즘 어때?",
      at: new Date(2026, 11, 16, 21, 4).getTime(),
    },
  ],
  facts: [
    {
      id: "3f0c9a52-long-random-id",
      text: "회사원이다",
      createdAt: new Date(2026, 10, 2, 8, 0).getTime(),
    },
  ],
};

describe("buildExtractionPrompt", () => {
  it("gives the notes with dates, the context and the new lines with short ids, speakers and local times", () => {
    const [system, user] = buildExtractionPrompt(input).messages;
    expect(system!.role).toBe("system");
    expect(JSON.parse(user!.content as string)).toEqual({
      knownNotes: [{ id: "n1", date: "2026-11-02", text: "회사원이다" }],
      context: [
        {
          id: "t1",
          speaker: "character",
          time: "2026-12-16 Wed 21:04",
          text: "요즘 어때?",
        },
      ],
      newLines: [
        {
          id: "t2",
          speaker: "user",
          time: "2026-12-16 Wed 21:05",
          text: "면접 금요일이야",
        },
      ],
    });
  });

  it("maps short ids back, and an id the model made up to none", () => {
    const { resolve } = buildExtractionPrompt(input);
    expect(
      resolve({
        action: "update",
        targetId: "n1",
        text: "x",
        importance: 0.5,
        sourceTurnId: "t2",
      }),
    ).toMatchObject({
      targetId: "3f0c9a52-long-random-id",
      sourceTurnId: "u2",
    });
    expect(
      resolve({ action: "retract", targetId: "n7", sourceTurnId: "t9" }),
    ).toEqual({ action: "retract", targetId: "", sourceTurnId: "" });
    expect(
      resolve({ action: "retract", targetId: " N1", sourceTurnId: "T2" }),
    ).toEqual({
      action: "retract",
      targetId: "3f0c9a52-long-random-id",
      sourceTurnId: "u2",
    });
  });
});

describe("parseExtractorReply", () => {
  const add = {
    action: "add",
    text: "금요일(12/18)에 면접이 있다",
    importance: 0.6,
    sourceTurnId: "u2",
  };

  it.each([
    ["plain JSON", JSON.stringify({ items: [add] })],
    ["a code fence", "```json\n" + JSON.stringify({ items: [add] }) + "\n```"],
    [
      "prose around it",
      `Here you go:\n${JSON.stringify({ items: [add] })}\nDone.`,
    ],
    [
      "a reasoning block first",
      `<think>Maybe {"items": []}? No.</think>${JSON.stringify({ items: [add] })}`,
    ],
    ["a bare array", JSON.stringify([add])],
    ["a bare array before a bracket", `${JSON.stringify([add])} (see [1])`],
    [
      "braces in the prose after it",
      `${JSON.stringify({ items: [add] })} (I used {braces})`,
    ],
    [
      "braces in the prose before it",
      `Format {json}: ${JSON.stringify({ items: [add] })}`,
    ],
    [
      "an unclosed bracket before it",
      `Notes [1: ${JSON.stringify({ items: [add] })}`,
    ],
    [
      "a reasoning block whose start was in the prompt",
      `Hmm, {maybe}.</think>${JSON.stringify({ items: [add] })}`,
    ],

    [
      "a bracket in the prose first",
      `Notes [1]: ${JSON.stringify({ items: [add] })}`,
    ],
  ])("reads %s", (_label, reply) => {
    expect(parseExtractorReply(reply)).toEqual([add]);
  });

  it("reads braces inside a string", () => {
    const braced = { ...add, text: "likes } and { in text" };
    expect(parseExtractorReply(JSON.stringify({ items: [braced] }))).toEqual([
      braced,
    ]);
  });

  it("reads every action, in any case", () => {
    expect(
      parseExtractorReply(
        JSON.stringify({
          items: [
            { ...add, action: "ADD" },
            { ...add, action: "update", targetId: "f1" },
            { action: "Retract", targetId: "f1", sourceTurnId: "u2" },
          ],
        }),
      ),
    ).toEqual([
      add,
      { ...add, action: "update", targetId: "f1" },
      { action: "retract", targetId: "f1", sourceTurnId: "u2" },
    ]);
  });

  it("reads the real list after an empty one in the prose", () => {
    expect(
      parseExtractorReply(
        `Known notes: []. Reply: ${JSON.stringify({ items: [add] })}`,
      ),
    ).toEqual([add]);
    expect(parseExtractorReply("[]")).toEqual([]);
  });

  it("takes items that say to do nothing as well-formed", () => {
    expect(
      parseExtractorReply(
        JSON.stringify({ items: [{ action: "None", sourceTurnId: "t1" }] }),
      ),
    ).toEqual([]);
    expect(
      parseExtractorReply(JSON.stringify({ items: [{ action: "skip" }, add] })),
    ).toEqual([add]);
  });

  it("throws when a do-nothing item comes with only garbled ones", () => {
    expect(() =>
      parseExtractorReply(
        JSON.stringify({
          items: [
            { action: "keep", targetId: "n1" },
            { type: "add", text: "x", source_turn_id: "t1" },
          ],
        }),
      ),
    ).toThrow(ExtractorReplyError);
  });

  it("throws when the reply stops inside its reasoning", () => {
    expect(() =>
      parseExtractorReply(
        `<think>Draft: ${JSON.stringify({ items: [add] })}. Hmm, but the user`,
      ),
    ).toThrow(ExtractorReplyError);
  });

  it("throws when every item has the wrong shape", () => {
    expect(() =>
      parseExtractorReply(
        JSON.stringify({
          items: [{ type: "add", text: "x", source_turn_id: "t1" }],
        }),
      ),
    ).toThrow(ExtractorReplyError);
  });

  it("drops items of the wrong shape and keeps the rest", () => {
    expect(
      parseExtractorReply(
        JSON.stringify({
          items: [
            null,
            "text",
            { ...add, action: "forget" },
            { ...add, sourceTurnId: 2 },
            { ...add, importance: "0.6" },
            { ...add, action: "update" },
            { action: "retract", sourceTurnId: "u2" },
            add,
          ],
        }),
      ),
    ).toEqual([add]);
  });

  it("reads an empty list as nothing to remember", () => {
    expect(parseExtractorReply('{"items": []}')).toEqual([]);
  });

  it.each([
    ["no JSON", "Nothing to remember."],
    ["broken JSON", '{"items": [{"action": "add",}'],
    ["no items list", '{"notes": []}'],
    ["no items list, with an array after it", '{"notes": []} and [1]'],
  ])("throws for %s", (_label, reply) => {
    expect(() => parseExtractorReply(reply)).toThrow(ExtractorReplyError);
  });
});

describe("createLLMExtractor", () => {
  it("sends the prompt with the signal and returns candidates with real ids", async () => {
    const llm = {
      generateResponse: vi.fn(async () =>
        JSON.stringify({
          items: [
            {
              action: "add",
              text: "면접",
              importance: 0.6,
              sourceTurnId: "t2",
            },
          ],
        }),
      ),
    };
    const signal = new AbortController().signal;

    await expect(
      createLLMExtractor(llm).extract(input, signal),
    ).resolves.toEqual([
      { action: "add", text: "면접", importance: 0.6, sourceTurnId: "u2" },
    ]);
    expect(llm.generateResponse).toHaveBeenCalledWith(
      buildExtractionPrompt(input).messages,
      { signal },
    );
  });
});

describe("parseExtractorReply: quotes a model didn't escape", () => {
  it("reads an item whose text quotes the user's words", () => {
    expect(
      parseExtractorReply(
        '{"items": [{"action": "add", "text": "wants to be called "boss" from now on", "importance": 0.6, "sourceTurnId": "t1"}]}',
      ),
    ).toEqual([
      {
        action: "add",
        text: 'wants to be called "boss" from now on',
        importance: 0.6,
        sourceTurnId: "t1",
      },
    ]);
  });
});
