// The character: everything that makes her this one and not another, read
// from a folder under `characters/` (docs/design.md 1). `OKAERI_CHARACTER`
// names the folder, `stella` by default; characters/README.md says what goes
// in it. Server-only: the page hands the browser what it needs.
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

import type { Character } from "@charivo/core";

import {
  SYSTEM_MESSAGE_RESERVE_CHARS,
  TTS_INSTRUCTIONS_MAX_CHARS,
} from "./app/api/chat-limits";

export const CHARACTERS_DIR = join(process.cwd(), "characters");
export const DEFAULT_CHARACTER = "stella";

export interface CharacterConfig {
  /** The language she speaks by default (BCP 47), for the page's `lang`. */
  language: string;
  /**
   * What Charivo is given. Its `id` is the folder's name and the memory's
   * characterId, so a character edited in place keeps what it remembers.
   */
  character: Character;
  /**
   * The local voice (`pnpm tts`) and the language it speaks, by the names
   * Qwen3-TTS CustomVoice knows them under; its model card lists them.
   */
  localVoice: { voice: string; language: string };
  /** The model file's path on disk; `/api/character/model` serves it. */
  modelPath: string;
  /** Her room, drawn behind her; the page shows the sky alone without one. */
  background?: CharacterBackground;
}

export interface CharacterBackground {
  /** The image's path on disk; `/api/character/background` serves it. */
  path: string;
  /** Its Content-Type, from the file's extension. */
  type: string;
  /**
   * Where the lamp that lights the room at night is, as fractions of the
   * image's width and height from its top-left.
   */
  lamp?: { x: number; y: number };
}

/** The image types a background can be, by extension. */
const BACKGROUND_TYPES: Record<string, string> = {
  webp: "image/webp",
  png: "image/png",
  avif: "image/avif",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
};

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const KEYS = new Set([
  "name",
  "language",
  "description",
  "personality",
  "voice",
  "localVoice",
  "model",
  "background",
]);
const VOICE_KEYS = new Set(["rate", "pitch", "volume", "instructions"]);
/** Short enough for the screens' lines and the system message's headroom. */
const MAX_NAME_CHARS = 64;
/** What Charivo writes around the persona takes the rest of the share. */
const MAX_PERSONA_CHARS = SYSTEM_MESSAGE_RESERVE_CHARS - 1_000;

/** A character folder that can't be used; the message names what's wrong. */
export class CharacterError extends Error {
  override name = "CharacterError";
}

const CHARACTER_KEY = Symbol.for("okaeri.character");

/**
 * The app's character: the one `OKAERI_CHARACTER` named when it was first
 * asked for, for the life of the process. The dev server reloads `.env*` as
 * it runs, and her page, her voice and her memory's scope must not part ways
 * when it does; a changed folder or setting applies after a restart. A
 * folder that failed to load is read again next time, so fixing it is
 * enough.
 */
export function getCharacter(): CharacterConfig {
  const holder = globalThis as { [CHARACTER_KEY]?: CharacterConfig };
  holder[CHARACTER_KEY] ??= loadCharacter();
  return holder[CHARACTER_KEY];
}

/** Reads and checks the character `OKAERI_CHARACTER` names in `env`. */
export function loadCharacter(
  env: Record<string, string | undefined> = process.env,
  dir: string = CHARACTERS_DIR,
): CharacterConfig {
  const id = env.OKAERI_CHARACTER?.trim() || DEFAULT_CHARACTER;
  if (!ID.test(id)) {
    throw new CharacterError(
      `OKAERI_CHARACTER must be a folder name of lowercase letters, digits, - and _, not "${id}"`,
    );
  }
  return readCharacter(dir, id);
}

function readCharacter(dir: string, id: string): CharacterConfig {
  const folder = join(dir, id);
  const file = join(folder, "character.json");
  const where = `characters/${id}/character.json`;
  if (!existsSync(file)) {
    throw new CharacterError(`${where} doesn't exist`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new CharacterError(
      `${where} isn't valid JSON: ${error instanceof Error ? error.message : error}`,
    );
  }
  const fail = (message: string): never => {
    throw new CharacterError(`${where}: ${message}`);
  };
  if (!isObject(raw)) return fail("must be an object");
  for (const k of Object.keys(raw)) {
    if (!KEYS.has(k)) fail(`unknown field "${k}"`);
  }

  const name = text(raw.name);
  if (!name || name.length > MAX_NAME_CHARS) {
    fail(
      `"name" must be a non-empty string of at most ${MAX_NAME_CHARS} characters`,
    );
  }
  const language = optionalText(raw.language, "language", fail) ?? "en";
  if (!LANGUAGE.test(language) || !isLocale(language)) {
    fail('"language" must be a language tag such as "en" or "ko"');
  }
  const description = optionalText(raw.description, "description", fail);
  const personality = optionalText(raw.personality, "personality", fail);
  if (
    (description ?? "").length + (personality ?? "").length >
    MAX_PERSONA_CHARS
  ) {
    fail(
      `"description" and "personality" together must be at most ${MAX_PERSONA_CHARS} characters`,
    );
  }

  let voice: Character["voice"];
  if (raw.voice !== undefined) {
    if (!isObject(raw.voice)) fail('"voice" must be an object');
    const v = raw.voice as Record<string, unknown>;
    for (const k of Object.keys(v)) {
      if (!VOICE_KEYS.has(k)) fail(`unknown field "voice.${k}"`);
    }
    for (const k of ["rate", "pitch", "volume"] as const) {
      if (
        v[k] !== undefined &&
        (typeof v[k] !== "number" || !Number.isFinite(v[k]) || v[k] < 0)
      ) {
        fail(`"voice.${k}" must be a number of at least 0`);
      }
    }
    if (typeof v.volume === "number" && v.volume > 1) {
      fail('"voice.volume" must be at most 1');
    }
    const instructions = optionalText(
      v.instructions,
      "voice.instructions",
      fail,
    );
    if ((instructions ?? "").length > TTS_INSTRUCTIONS_MAX_CHARS) {
      fail(
        `"voice.instructions" must be at most ${TTS_INSTRUCTIONS_MAX_CHARS} characters`,
      );
    }
    // No voiceId: the Web Speech player matches it against the browser's
    // voice names, which differ per browser and OS, and the local voice is
    // `localVoice`.
    voice = {
      rate: v.rate as number | undefined,
      pitch: v.pitch as number | undefined,
      volume: v.volume as number | undefined,
      instructions,
    };
  }

  if (!isObject(raw.localVoice)) {
    fail('"localVoice" must be an object with "voice" and "language"');
  }
  const local = raw.localVoice as Record<string, unknown>;
  const localVoice = {
    voice: text(local.voice),
    language: text(local.language),
  };
  if (!localVoice.voice || !localVoice.language) {
    fail(
      '"localVoice.voice" and "localVoice.language" must be non-empty strings',
    );
  }

  const modelPath = fileInFolder(folder, raw.model, "model", fail);

  let background: CharacterBackground | undefined;
  if (raw.background !== undefined) {
    if (!isObject(raw.background)) {
      fail('"background" must be an object with "image"');
    }
    const b = raw.background as Record<string, unknown>;
    for (const k of Object.keys(b)) {
      if (k !== "image" && k !== "lamp")
        fail(`unknown field "background.${k}"`);
    }
    const path = fileInFolder(folder, b.image, "background.image", fail);
    const file = basename(path);
    const dot = file.lastIndexOf(".");
    const type =
      dot > 0 ? BACKGROUND_TYPES[file.slice(dot + 1).toLowerCase()] : undefined;
    if (!type) {
      return fail(
        `"background.image" must be a ${Object.keys(BACKGROUND_TYPES).join(", ")} file`,
      );
    }
    let lamp: CharacterBackground["lamp"];
    if (b.lamp !== undefined) {
      const l = isObject(b.lamp) ? b.lamp : {};
      if (
        !isObject(b.lamp) ||
        Object.keys(l).some((k) => k !== "x" && k !== "y") ||
        !isFraction(l.x) ||
        !isFraction(l.y)
      ) {
        fail('"background.lamp" must be { "x", "y" }, each from 0 to 1');
      }
      lamp = { x: l.x as number, y: l.y as number };
    }
    background = { path, type, lamp };
  }

  return {
    language,
    character: { id, name, description, personality, voice },
    localVoice,
    modelPath,
    background,
  };
}

/** The path of the file `value` names in the folder, which must exist. */
function fileInFolder(
  folder: string,
  value: unknown,
  field: string,
  fail: (message: string) => never,
): string {
  const name = text(value);
  if (
    !name ||
    name.includes("/") ||
    name.includes("\\") ||
    name.startsWith(".")
  ) {
    fail(`"${field}" must be the name of a file in the folder`);
  }
  const path = join(folder, name);
  if (!existsSync(path) || !statSync(path).isFile()) {
    fail(`"${field}" names "${name}", which isn't a file in the folder`);
  }
  return path;
}

/** Whether the browser's Intl takes the tag, as the regex alone doesn't. */
function isLocale(tag: string): boolean {
  try {
    Intl.getCanonicalLocales(tag);
    return true;
  } catch {
    return false;
  }
}

function isFraction(value: unknown): boolean {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function optionalText(
  value: unknown,
  field: string,
  fail: (message: string) => never,
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") fail(`"${field}" must be a string`);
  return (value as string).trim() || undefined;
}
