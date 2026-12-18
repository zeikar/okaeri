import { CharivoProviderError, type BrainTurnResult } from "@charivo/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  heardLine,
  reportMoment,
  reportLeaving,
  reportSettled,
} from "./server-reports";

const error = new CharivoProviderError("x");

describe("heardLine", () => {
  it.each<[string, BrainTurnResult, boolean | undefined]>([
    ["completed", { status: "completed", text: "hi" }, true],
    [
      "cut after playback began",
      { status: "cancelled", text: "hi", heardText: "hi" },
      true,
    ],
    [
      "cut before playback began",
      { status: "cancelled", text: "hi", heardText: "" },
      false,
    ],
    [
      "cut before her reply reached the stage",
      { status: "cancelled", text: "" },
      false,
    ],
    [
      "cut after playback began, amount unknown",
      { status: "cancelled", text: "hi" },
      true,
    ],
    [
      "speech failed",
      { status: "failed", stage: "tts", text: "hi", error },
      true,
    ],
    [
      "generation failed",
      { status: "failed", stage: "generate", text: "", error },
      false,
    ],
    [
      "showing it failed",
      { status: "failed", stage: "render", text: "hi", error },
      false,
    ],
    ["silent", { status: "silent" }, undefined],
  ])("%s", (_label, result, expected) => {
    expect(heardLine(result)).toBe(expected);
  });
});

describe("reports", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts JSON that outlives the page, and nothing for a silent input", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    reportSettled("user-1-1", { status: "completed", text: "hi" });
    reportSettled("event-1-2", { status: "silent" });
    await reportLeaving();

    expect(fetchMock.mock.calls).toEqual([
      [
        "/api/chat/settled",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ inputId: "user-1-1", heard: true }),
          keepalive: true,
        }),
      ],
      [
        "/api/visit",
        expect.objectContaining({
          body: JSON.stringify({ event: "leave" }),
          keepalive: true,
        }),
      ],
    ]);
  });

  it("rejects a visit report the server refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    await expect(reportMoment("enter")).rejects.toThrow("answered 500");
  });

  it.each([
    ['{"success": true, "cue": "greet"}', "greet"],
    ['{"success": true, "cue": null}', null],
    ['{"success": true}', null],
  ])("reads her cue from %s", async (body, cue) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(body, { status: 200 })),
    );
    expect(await reportMoment("silence")).toBe(cue);
  });
});
