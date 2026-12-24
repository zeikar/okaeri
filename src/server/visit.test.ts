import { describe, expect, it, vi } from "vitest";

import type { App } from "./app";
import { endVisit, tabIdOf } from "./visit";

describe("endVisit", () => {
  function make(visit: string | null) {
    const left = vi.fn();
    const chats = new Map<string, AbortController>();
    return {
      app: { visit, chats, conversations: { left } } as unknown as App,
      left,
    };
  }

  it("clears the visit and closes its session, once", () => {
    const { app, left } = make("page-1");
    endVisit(app);
    expect(app.visit).toBeNull();
    endVisit(app);
    expect(left).toHaveBeenCalledTimes(1);
  });

  it("stops the calls in flight, before it closes the session", () => {
    const { app, left } = make("page-1");
    const calls = [new AbortController(), new AbortController()];
    calls.forEach((call, i) => app.chats.set(`user-${i}`, call));
    left.mockImplementation(() => {
      expect(calls.map((call) => call.signal.aborted)).toEqual([true, true]);
    });
    endVisit(app);
    expect(left).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a visit", () => {
    const { app, left } = make(null);
    endVisit(app);
    expect(left).not.toHaveBeenCalled();
  });

  it("clears the visit even when the close throws", () => {
    const { app, left } = make("page-1");
    left.mockImplementation(() => {
      throw new Error("SQLITE_BUSY");
    });
    expect(() => endVisit(app)).toThrow("SQLITE_BUSY");
    expect(app.visit).toBeNull();
  });
});

describe("tabIdOf", () => {
  it.each([
    ["3f1c2b9e-1a2b-4c3d-8e9f-0123456789ab", true],
    ["", false],
    ["a".repeat(65), false],
    ["../x", false],
    [42, false],
  ])("%j → valid %s", (value, valid) => {
    expect(tabIdOf(value) !== null).toBe(valid);
  });
});
