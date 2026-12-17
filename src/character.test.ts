import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHARACTER, MODEL_PATH } from "./character";
import {
  SYSTEM_MESSAGE_RESERVE_CHARS,
  TTS_INSTRUCTIONS_MAX_CHARS,
} from "./app/api/chat-limits";

// Checks whichever character character.ts holds, so it fails for a mistake in
// that file, not for a different choice.

const publicFile = (path: string) =>
  new URL(`../public${path}`, import.meta.url);

describe("the character", () => {
  it("has a name and a fixed id", () => {
    expect(CHARACTER.name.trim()).not.toBe("");
    expect(CHARACTER.id).toBe("okaeri");
  });

  it("has its model", () => {
    expect(existsSync(publicFile(MODEL_PATH))).toBe(true);
  });

  it("has a speaking style short enough for the voice route", () => {
    expect(CHARACTER.voice?.instructions?.length ?? 0).toBeLessThanOrEqual(
      TTS_INSTRUCTIONS_MAX_CHARS,
    );
  });

  it("has a persona that fits the chat route's share for the system message", () => {
    const persona = `${CHARACTER.description ?? ""}${CHARACTER.personality ?? ""}`;
    // The rest is for what Charivo writes around it.
    expect(persona.length).toBeLessThanOrEqual(
      SYSTEM_MESSAGE_RESERVE_CHARS - 1_000,
    );
  });
});
