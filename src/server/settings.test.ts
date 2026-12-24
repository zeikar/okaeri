import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return { ...actual, rename: vi.fn(actual.rename) };
});

import {
  CHAT_OPENAI_MODEL,
  CLIENT_LLM_TIMEOUT_MS,
} from "../app/api/chat-limits";
import { readLLMConfig } from "../app/api/llm-config";
import { DEFAULT_CHARACTER } from "../character";
import {
  createSettingsStore,
  settingsEnv,
  SettingsError,
  settingsView,
  type Cipher,
} from "./settings";

const KEY = "sk-plain-as-day";
/** Undone by itself, and nothing like the text it is given. */
const reversed = (text: string) => [...text].reverse().join("");
const cipher: Cipher = {
  encrypt: async (text) => Buffer.from(reversed(text)),
  decrypt: async (encrypted) => reversed(encrypted.toString()),
};
const refusing = async () => {
  throw new Error(`no keychain for ${KEY}`);
};

const OPENAI = { provider: "openai", apiKey: KEY };
const LOCAL = {
  provider: "local",
  baseURL: "http://127.0.0.1:11434/v1",
  model: "qwen3:8b",
  contextTokens: "",
};
const LOCAL_ENV = {
  OKAERI_LLM_BASE_URL: "http://127.0.0.1:1/v1",
  OKAERI_LLM_MODEL: "env-model",
  OKAERI_LLM_API_KEY: "sk-env-local",
  OKAERI_LLM_CONTEXT_TOKENS: "8192",
};
const draft = (llm?: unknown, rest = {}) => ({
  llm,
  character: "stella",
  location: "",
  ...rest,
});

let dir: string;
let file: string;
const open = (over: Partial<Cipher> = {}) =>
  createSettingsStore({ file, cipher: { ...cipher, ...over } });
/** What is stored after a save and the restart that follows it. */
const saved = async (next: Record<string, unknown>) => {
  await (await open()).save(next);
  return (await open()).stored;
};

let logged: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "okaeri-settings-"));
  file = join(dir, "settings.json");
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  // Whatever went wrong, the key wasn't in what was said about it.
  expect(JSON.stringify(logged.mock.calls)).not.toContain(KEY);
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

describe("the settings file", () => {
  it("is empty settings while there is none", async () => {
    expect((await open()).stored).toEqual({});
    expect(logged).not.toHaveBeenCalled();
  });

  it("gives back what was saved, for the user alone to read", async () => {
    const llm = { ...LOCAL, contextTokens: "16384" };
    expect(
      await saved(draft(llm, { character: "okaeri", location: "1,2" })),
    ).toEqual({ llm, character: "okaeri", location: "1,2" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(dir)).toEqual(["settings.json"]);
  });

  it("never holds the key in the clear", async () => {
    expect((await saved(draft(OPENAI))).llm).toEqual(OPENAI);
    const written = readFileSync(file, "utf8");
    expect(written).not.toContain(KEY);
    expect(written).not.toContain(Buffer.from(KEY).toString("base64"));
  });

  it("is left as it was by a write that fails", async () => {
    const store = await open();
    await store.save(draft(LOCAL));
    const before = readFileSync(file, "utf8");
    const failure = Object.assign(new Error("full"), { code: "ENOSPC" });
    vi.mocked(rename).mockRejectedValueOnce(failure);
    await expect(store.save(draft(OPENAI))).rejects.toBe(failure);
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(readdirSync(dir)).toEqual(["settings.json"]);
  });

  it("isn't written when the key can't be encrypted", async () => {
    const store = await open({ encrypt: refusing });
    await expect(store.save(draft(OPENAI))).rejects.toThrow(
      new SettingsError(
        "The key couldn't be encrypted on this computer, so nothing was saved.",
      ),
    );
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("saving", () => {
  it.each([
    [{ ...LOCAL, baseURL: "" }, /web address/],
    [{ ...LOCAL, baseURL: "not a url" }, /web address/],
    [{ ...LOCAL, baseURL: "file:///etc/hosts" }, /web address/],
    [{ ...LOCAL, baseURL: `http://me:${KEY}@host/v1` }, /user name/],
    [{ ...LOCAL, model: "  " }, /model name/],
    [{ ...LOCAL, contextTokens: "4095" }, /at least 4096/],
    [{ ...LOCAL, contextTokens: "lots" }, /at least 4096/],
    [{ provider: "openai" }, /Enter an OpenAI key/],
    [{ provider: "openai", apiKey: "  " }, /Enter an OpenAI key/],
    [{ provider: "claude" }, /Choose/],
    [null, /Choose/],
  ])("refuses a model of %j", async (llm, message) => {
    const refusal = await (await open()).save(draft(llm)).catch((e) => e);
    expect(refusal).toBeInstanceOf(SettingsError);
    expect(refusal.message).toMatch(message);
    expect(refusal.message).not.toContain(KEY);
    expect(readdirSync(dir)).toEqual([]);
  });

  it.each([
    [{ character: "nobody" }, /folder couldn't be read/],
    [{ character: "../characters/stella" }, /folder couldn't be read/],
    [{ location: "Seoul" }, /latitude and a longitude/],
    [{ location: "91,0" }, /latitude and a longitude/],
  ])("refuses %j", async (rest, message) => {
    const store = await open();
    await expect(store.save(draft(LOCAL, rest))).rejects.toThrow(message);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("keeps the stored key when none is entered", async () => {
    await saved(draft(OPENAI));
    expect((await saved(draft({ provider: "openai" }))).llm).toEqual(OPENAI);
  });

  it("keeps her model when it is left out", async () => {
    await saved(draft(OPENAI));
    expect(await saved(draft(undefined, { location: "1,2" }))).toEqual(
      draft(OPENAI, { location: "1,2" }),
    );
  });

  it("drops the other provider's group", async () => {
    await saved(draft(OPENAI));
    expect((await saved(draft(LOCAL))).llm).toEqual(LOCAL);
    await expect(saved(draft({ provider: "openai" }))).rejects.toThrow(
      "Enter an OpenAI key",
    );
    expect((await saved(draft(OPENAI))).llm).toEqual(OPENAI);
  });

  it("asks for the model again when the stored one can't be read", async () => {
    await saved(draft(OPENAI));
    const store = await open({ decrypt: refusing });
    // Written without it, the next start would go by the environment.
    await expect(store.save(draft())).rejects.toThrow("Choose");
    await expect(store.save(draft({ provider: "openai" }))).rejects.toThrow(
      "Enter an OpenAI key",
    );
    await store.save(draft(OPENAI));
    expect((await open()).stored.llm).toEqual(OPENAI);
  });
});

describe("settingsEnv", () => {
  it("is the environment for what was never saved", () => {
    const env = { ...LOCAL_ENV, OKAERI_LOCATION: "1,2" };
    expect(settingsEnv({}, env)).toEqual(env);
  });

  it("hides the environment's OpenAI key behind a stored local server", async () => {
    const { stored } = await openAfter(draft(LOCAL));
    const env = settingsEnv(stored, {
      OPENAI_API_KEY: KEY,
      OKAERI_LLM_API_KEY: "sk-env-local",
      OKAERI_LLM_TIMEOUT_MS: "1000",
    });
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(readLLMConfig(env)).toMatchObject({
      config: {
        apiKey: "local",
        baseURL: LOCAL.baseURL,
        model: LOCAL.model,
        timeoutMs: CLIENT_LLM_TIMEOUT_MS - 10_000,
      },
    });
  });

  it("hides the environment's local server behind a stored key", async () => {
    const { stored } = await openAfter(draft(OPENAI));
    const result = readLLMConfig(settingsEnv(stored, LOCAL_ENV));
    expect(result).toMatchObject({
      config: { apiKey: KEY, model: CHAT_OPENAI_MODEL },
    });
    expect(result).not.toHaveProperty("config.baseURL");
  });

  it.each([
    ["the environment's local server", LOCAL_ENV],
    ["the environment's OpenAI key", { OPENAI_API_KEY: "sk-env" }],
  ])(
    "never falls back to %s when the stored key can't be read",
    async (_, env) => {
      await openAfter(draft(OPENAI));
      const { stored } = await open({ decrypt: refusing });
      expect(readLLMConfig(settingsEnv(stored, env)).ok).toBe(false);
      expect(logged).toHaveBeenCalledWith(
        "Failed to decrypt the OpenAI key: Error",
      );

      writeFileSync(file, `{"llm": ${KEY}`);
      const corrupt = await open();
      expect(readLLMConfig(settingsEnv(corrupt.stored, env)).ok).toBe(false);
      expect(logged).toHaveBeenCalledWith(
        "Failed to read the settings: SyntaxError",
      );
    },
  );

  it("doesn't take a file it can't open for a missing one", async () => {
    mkdirSync(file);
    expect((await open()).stored).toEqual({ llm: "unreadable" });
  });

  it("is the default character when the stored one's folder is gone", () => {
    expect(settingsEnv({ character: "okaeri" }, {}).OKAERI_CHARACTER).toBe(
      "okaeri",
    );
    expect(logged).not.toHaveBeenCalled();
    expect(settingsEnv({ character: "gone" }, {}).OKAERI_CHARACTER).toBe(
      DEFAULT_CHARACTER,
    );
    expect(logged).toHaveBeenCalledOnce();
  });

  it("lets an emptied location hide the environment's", () => {
    const env = settingsEnv({ location: "" }, { OKAERI_LOCATION: "1,2" });
    expect(env.OKAERI_LOCATION).toBe("");
  });

  const openAfter = async (next: Record<string, unknown>) => {
    await (await open()).save(next);
    return open();
  };
});

describe("settingsView", () => {
  const viewOf = (
    stored: Parameters<typeof settingsEnv>[0],
    env: Record<string, string> = {},
  ) => settingsView(stored, settingsEnv(stored, env));

  it("says a key is stored and never what it is", () => {
    const view = viewOf({ llm: { provider: "openai", apiKey: KEY } });
    expect(view).toMatchObject({
      llm: { provider: "openai", source: "settings", keyStored: true },
      configured: true,
    });
    expect(JSON.stringify(view)).not.toContain(KEY);
  });

  it("shows a stored local server, the character and the location", () => {
    const view = viewOf({
      llm: { ...LOCAL, provider: "local" },
      character: "okaeri",
      location: "1,2",
    });
    expect(view).toEqual({
      llm: { ...LOCAL, source: "settings", keyStored: false },
      character: "okaeri",
      characters: [
        { id: "okaeri", name: "Kaeri" },
        { id: "stella", name: "Stella" },
      ],
      location: "1,2",
      configured: true,
    });
  });

  it("says when the environment supplies her model, and not its key", () => {
    expect(viewOf({}, LOCAL_ENV).llm).toMatchObject({
      provider: "local",
      source: "environment",
      model: "env-model",
    });
    const view = viewOf({}, { OPENAI_API_KEY: KEY });
    expect(view.llm).toMatchObject({ source: "environment", keyStored: false });
    expect(JSON.stringify(view)).not.toContain(KEY);
  });

  it("isn't configured with nothing chosen, or a model it can't read", () => {
    expect(viewOf({})).toMatchObject({
      llm: { source: "none" },
      character: DEFAULT_CHARACTER,
      configured: false,
    });
    expect(viewOf({ llm: "unreadable" }, LOCAL_ENV)).toMatchObject({
      llm: { source: "unreadable", baseURL: "" },
      configured: false,
    });
  });
});
