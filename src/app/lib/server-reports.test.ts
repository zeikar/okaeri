import { CharivoProviderError, type BrainTurnResult } from "@charivo/core";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  claimVisit,
  heardLine,
  NotTheVisitError,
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

    await claimVisit("tab-1");
    await reportSettled("tab-1", "user-1-1", {
      status: "completed",
      text: "hi",
    });
    await reportSettled("tab-1", "event-1-2", { status: "silent" });
    await reportLeaving("tab-1");

    expect(fetchMock.mock.calls).toEqual([
      [
        "/api/visit",
        expect.objectContaining({
          body: JSON.stringify({ tab: "tab-1", event: "claim" }),
          keepalive: true,
        }),
      ],
      [
        "/api/chat/settled",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tab: "tab-1",
            inputId: "user-1-1",
            heard: true,
          }),
          keepalive: true,
        }),
      ],
      [
        "/api/visit",
        expect.objectContaining({
          body: JSON.stringify({ tab: "tab-1", event: "leave" }),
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
    await expect(reportMoment("tab-1", "enter")).rejects.toThrow(
      "answered 500",
    );
  });

  it("says so when this page is not the visit, to a settled report too", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 409 })),
    );
    await expect(reportMoment("tab-1", "silence")).rejects.toBeInstanceOf(
      NotTheVisitError,
    );
    await expect(
      reportSettled("tab-1", "user-1-1", { status: "completed", text: "hi" }),
    ).rejects.toBeInstanceOf(NotTheVisitError);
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
    expect(await reportMoment("tab-1", "silence")).toBe(cue);
  });
});
