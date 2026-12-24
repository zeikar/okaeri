import { describe, expect, it, vi } from "vitest";

import { getCharacter } from "../../../character";
import { GET } from "./route";

// The shipped character, whatever the shell sets.
vi.stubEnv("OKAERI_CHARACTER", "");

describe("GET /api/character", () => {
  it("answers Stella, her language and her room's lamp", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const { character, background } = getCharacter();
    expect(await response.json()).toEqual({
      character: JSON.parse(JSON.stringify(character)),
      language: "en",
      room: { lamp: background!.lamp },
    });
    expect(character.name).toBe("Stella");
  });
});
