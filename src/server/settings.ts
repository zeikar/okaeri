/**
 * What the user chose in Settings: one JSON file, the OpenAI key in it
 * encrypted. It is read once, at startup, and mapped onto the environment
 * variables' names, so what reads those keeps its own checks. Server-only.
 */
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  MAX_LLM_TIMEOUT_MS,
  MIN_CONTEXT_TOKENS,
  readLLMConfig,
} from "../app/api/llm-config";
import type { SettingsView } from "../app/lib/settings-view";
import { DEFAULT_CHARACTER, loadCharacter } from "../character";
import { errorKind } from "./error-kind";
import { host } from "./host";
import { readLocation } from "./weather";

type Env = Record<string, string | undefined>;

type LocalServer = {
  provider: "local";
  baseURL: string;
  model: string;
  /** Empty for the default. */
  contextTokens: string;
};

/** What is stored; a group never saved is absent. */
export type Settings = {
  /** `unreadable`: saved, but the file or the key in it can't be read. */
  llm?: { provider: "openai"; apiKey: string } | LocalServer | "unreadable";
  character?: string;
  /** Empty for none. */
  location?: string;
};

type SettingsFile = {
  llm?: { provider: "openai"; encryptedKey: string } | LocalServer;
  character?: string;
  location?: string;
};

/** What encrypts the key: Electron's `safeStorage`, which only main has. */
export type Cipher = {
  encrypt(text: string): Promise<Buffer>;
  decrypt(encrypted: Buffer): Promise<string>;
};

export type SettingsStore = {
  /** As read at startup; a save applies from the next one. */
  stored: Settings;
  /** Checks a `SettingsDraft` and writes it, or throws and writes nothing. */
  save(draft: Record<string, unknown>): Promise<void>;
};

/** A save that is refused; the message is for the user. */
export class SettingsError extends Error {
  override name = "SettingsError";
}

export async function createSettingsStore({
  file,
  cipher,
}: {
  file: string;
  cipher: Cipher;
}): Promise<SettingsStore> {
  const stored = await readSettings(file, cipher);
  return {
    stored,
    save: async (draft) =>
      writeSettings(file, await encrypted(check(draft, stored), cipher)),
  };
}

async function readSettings(file: string, cipher: Cipher): Promise<Settings> {
  try {
    const { llm, ...rest } = JSON.parse(
      await readFile(file, "utf8"),
    ) as SettingsFile;
    if (llm?.provider !== "openai") return { llm, ...rest };
    return { llm: await decrypted(llm.encryptedKey, cipher), ...rest };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    console.error(`Failed to read the settings: ${errorKind(error)}`);
    return { llm: "unreadable" };
  }
}

async function decrypted(
  encryptedKey: string,
  cipher: Cipher,
): Promise<Settings["llm"]> {
  try {
    const apiKey = await cipher.decrypt(Buffer.from(encryptedKey, "base64"));
    return { provider: "openai", apiKey };
  } catch (error) {
    console.error(`Failed to decrypt the OpenAI key: ${errorKind(error)}`);
    return "unreadable";
  }
}

async function encrypted(
  { llm, ...rest }: Settings & { llm?: Exclude<Settings["llm"], "unreadable"> },
  cipher: Cipher,
): Promise<SettingsFile> {
  if (llm?.provider !== "openai") return { llm, ...rest };
  try {
    const key = await cipher.encrypt(llm.apiKey);
    return {
      llm: { provider: "openai", encryptedKey: key.toString("base64") },
      ...rest,
    };
  } catch (error) {
    console.error(`Failed to encrypt the OpenAI key: ${errorKind(error)}`);
    throw new SettingsError(
      "The key couldn't be encrypted on this computer, so nothing was saved.",
    );
  }
}

/** Whole or not at all: a file cut short would lose her model. */
async function writeSettings(file: string, next: SettingsFile): Promise<void> {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

/** What to store for the draft, or a SettingsError saying what is wrong. */
function check(draft: Record<string, unknown>, stored: Settings) {
  const character = text(draft.character);
  try {
    loadCharacter({ OKAERI_CHARACTER: character });
  } catch {
    throw new SettingsError("That character's folder couldn't be read.");
  }
  const location = text(draft.location);
  try {
    readLocation({ OKAERI_LOCATION: location });
  } catch {
    throw new SettingsError(
      "The location is a latitude and a longitude in degrees, such as 37.57,126.98.",
    );
  }
  return { llm: checkLLM(draft.llm, stored.llm), character, location };
}

function checkLLM(draft: unknown, stored: Settings["llm"]) {
  if (draft === undefined && stored !== "unreadable") return stored;
  const fields = (draft ?? {}) as Record<string, unknown>;
  if (fields.provider === "openai") {
    const apiKey = text(fields.apiKey);
    if (apiKey) return { provider: "openai" as const, apiKey };
    if (typeof stored === "object" && stored.provider === "openai") {
      return stored;
    }
    throw new SettingsError("Enter an OpenAI key.");
  }
  if (fields.provider !== "local") {
    throw new SettingsError("Choose OpenAI or a local server.");
  }

  const baseURL = text(fields.baseURL);
  const url = URL.canParse(baseURL) ? new URL(baseURL) : null;
  if (!url || !/^https?:$/.test(url.protocol)) {
    throw new SettingsError(
      "The base URL is a web address, such as http://127.0.0.1:11434/v1.",
    );
  }
  // It is stored in the clear and shown again in the sheet.
  if (url.username || url.password) {
    throw new SettingsError(
      "The base URL can't have a user name or password in it.",
    );
  }
  const model = text(fields.model);
  if (!model) throw new SettingsError("Enter the local server's model name.");
  const contextTokens = text(fields.contextTokens);
  if (
    contextTokens &&
    !(
      Number.isInteger(Number(contextTokens)) &&
      Number(contextTokens) >= MIN_CONTEXT_TOKENS
    )
  ) {
    throw new SettingsError(
      `The context size is a whole number of at least ${MIN_CONTEXT_TOKENS}, or empty.`,
    );
  }
  return { provider: "local" as const, baseURL, model, contextTokens };
}

const LLM_VARIABLES = [
  "OPENAI_API_KEY",
  "OKAERI_LLM_BASE_URL",
  "OKAERI_LLM_MODEL",
  "OKAERI_LLM_API_KEY",
  "OKAERI_LLM_TIMEOUT_MS",
  "OKAERI_LLM_CONTEXT_TOKENS",
];

/**
 * What the readers of the environment are given instead of `env`. A stored
 * model replaces all of its variables, so a conversation never goes to a
 * provider the user didn't choose; one that can't be read leaves none.
 */
export function settingsEnv(
  { llm, character, location }: Settings,
  env: Env,
): Env {
  const mapped = { ...env };
  if (llm) for (const name of LLM_VARIABLES) delete mapped[name];
  if (typeof llm === "object") {
    if (llm.provider === "openai") {
      mapped.OPENAI_API_KEY = llm.apiKey;
    } else {
      mapped.OKAERI_LLM_BASE_URL = llm.baseURL;
      mapped.OKAERI_LLM_MODEL = llm.model;
      mapped.OKAERI_LLM_CONTEXT_TOKENS = llm.contextTokens;
      // A local model can be slow, and Settings has no field for it.
      mapped.OKAERI_LLM_TIMEOUT_MS = String(MAX_LLM_TIMEOUT_MS);
    }
  }
  if (character !== undefined) {
    mapped.OKAERI_CHARACTER = character;
    try {
      loadCharacter(mapped);
    } catch (error) {
      console.error(
        `The chosen character can't be loaded, so she is ${DEFAULT_CHARACTER}: ${errorKind(error)}`,
      );
      mapped.OKAERI_CHARACTER = DEFAULT_CHARACTER;
    }
  }
  if (location !== undefined) mapped.OKAERI_LOCATION = location;
  return mapped;
}

/** What the sheet shows, given what is stored and what it was mapped to. */
export function settingsView({ llm }: Settings, env: Env): SettingsView {
  const configured = readLLMConfig(env).ok;
  return {
    llm: {
      provider: env.OKAERI_LLM_BASE_URL ? "local" : "openai",
      source:
        llm === "unreadable"
          ? "unreadable"
          : llm
            ? "settings"
            : configured
              ? "environment"
              : "none",
      keyStored: typeof llm === "object" && llm.provider === "openai",
      baseURL: env.OKAERI_LLM_BASE_URL ?? "",
      model: env.OKAERI_LLM_MODEL ?? "",
      contextTokens: env.OKAERI_LLM_CONTEXT_TOKENS ?? "",
    },
    character: env.OKAERI_CHARACTER?.trim() || DEFAULT_CHARACTER,
    characters: charactersToPick(),
    location: env.OKAERI_LOCATION ?? "",
    configured,
  };
}

function charactersToPick(): SettingsView["characters"] {
  return readdirSync(join(host().resourcesDir, "characters")).flatMap((id) => {
    try {
      const { character } = loadCharacter({ OKAERI_CHARACTER: id });
      return [{ id, name: character.name }];
    } catch {
      // Not a character's folder (the README is there too), or a broken one.
      return [];
    }
  });
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
