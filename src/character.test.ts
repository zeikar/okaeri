import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CharacterError, DEFAULT_CHARACTER, loadCharacter } from "./character";

describe("the shipped character", () => {
  it("loads, with okaeri as its id so what she remembers stays hers", () => {
    const { character, localVoice, modelPath } = loadCharacter({});
    expect(DEFAULT_CHARACTER).toBe("okaeri");
    expect(character.id).toBe("okaeri");
    expect(character.name.trim()).not.toBe("");
    expect(localVoice.voice).not.toBe("");
    expect(modelPath.endsWith(join("characters", "okaeri", "model.iki"))).toBe(
      true,
    );
  });
});

describe("loadCharacter", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "okaeri-characters-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const VALID = {
    name: "Mio",
    personality: "Quiet and dry.",
    voice: { volume: 0.5, instructions: "Calm." },
    localVoice: { voice: "vivian", language: "english" },
    model: "mio.iki",
  };
  function write(id: string, json: unknown, model = "mio.iki") {
    mkdirSync(join(dir, id));
    writeFileSync(
      join(dir, id, "character.json"),
      typeof json === "string" ? json : JSON.stringify(json),
    );
    writeFileSync(join(dir, id, model), "model");
  }
  const load = (id: string) => loadCharacter({ OKAERI_CHARACTER: id }, dir);

  it("reads the folder OKAERI_CHARACTER names, its name as the id", () => {
    write("mio", VALID);
    const { character, localVoice, modelPath } = load("mio");
    expect(character).toMatchObject({
      id: "mio",
      name: "Mio",
      personality: "Quiet and dry.",
      voice: { volume: 0.5, instructions: "Calm." },
    });
    expect(localVoice).toEqual({ voice: "vivian", language: "english" });
    expect(modelPath).toBe(join(dir, "mio", "mio.iki"));
  });

  it("refuses a name that could leave the characters folder", () => {
    for (const id of ["../okaeri", "a/b", "Mio", ".hidden", ""]) {
      if (id === "") continue; // empty means the default
      expect(() => load(id)).toThrow(CharacterError);
    }
  });

  it("names what's wrong with a folder it can't use", () => {
    const cases: [string, unknown, RegExp][] = [
      ["missing", undefined, /doesn't exist/],
      ["badjson", "{", /isn't valid JSON/],
      ["noname", { ...VALID, name: " " }, /"name"/],
      ["typo", { ...VALID, personalty: "x" }, /unknown field "personalty"/],
      ["loud", { ...VALID, voice: { volume: 2 } }, /voice.volume/],
      ["novoice", { ...VALID, localVoice: undefined }, /"localVoice"/],
      ["escape", { ...VALID, model: "../x.iki" }, /"model"/],
      ["nomodel", { ...VALID, model: "other.iki" }, /isn't a file/],
      ["longname", { ...VALID, name: "x".repeat(65) }, /"name"/],
      [
        "long",
        { ...VALID, personality: "x".repeat(6_000) },
        /at most \d+ characters/,
      ],
    ];
    for (const [id, json, message] of cases) {
      if (json !== undefined) write(id, json);
      expect(() => load(id)).toThrow(message);
    }
  });
});
