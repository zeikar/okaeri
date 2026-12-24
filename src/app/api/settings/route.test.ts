import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { host, setHost } from "../../../server/host";
import { createSettingsStore, settingsEnv } from "../../../server/settings";
import { POST } from "./route";

const KEY = "sk-plain-as-day";
const MODEL = {
  provider: "local",
  baseURL: "http://127.0.0.1:11434/v1",
  model: "qwen3:8b",
  contextTokens: "",
};
const SAVE = { op: "save", llm: MODEL, character: "stella", location: "" };

const post = (body: unknown, contentType = "application/json") =>
  POST(
    new Request("app://okaeri/api/settings", {
      method: "POST",
      headers: { "content-type": contentType },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

describe("POST /api/settings", () => {
  const defaults = host();
  const restart = vi.fn();
  let dir: string;
  /** Starts her on what is in the folder. */
  const start = async () => {
    const settings = await createSettingsStore({
      file: join(dir, "settings.json"),
      cipher: {
        encrypt: async (text) => Buffer.from([...text].reverse().join("")),
        decrypt: async (bytes) => [...bytes.toString()].reverse().join(""),
      },
    });
    const env = settingsEnv(settings.stored, {});
    setHost({ ...defaults, env: () => env, settings, restart });
  };
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "okaeri-settings-"));
    restart.mockClear();
    await start();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setHost(defaults);
    rmSync(dir, { recursive: true, force: true });
  });

  const read = async () =>
    ((await (await post({ op: "read" })).json()) as { settings: unknown })
      .settings;

  it("reads what the form shows", async () => {
    expect(await read()).toMatchObject({ configured: false });
    expect(restart).not.toHaveBeenCalled();
  });

  it("restarts her once for a written save, which she then goes by", async () => {
    const response = await post(SAVE);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(restart).toHaveBeenCalledOnce();
    await start();
    expect(await read()).toMatchObject({ configured: true, llm: MODEL });
  });

  it("never answers with the key", async () => {
    const llm = { provider: "openai", apiKey: KEY };
    const response = await post({ ...SAVE, llm });
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(KEY);
    await start();
    const view = await read();
    expect(view).toMatchObject({ configured: true, llm: { keyStored: true } });
    expect(JSON.stringify(view)).not.toContain(KEY);
  });

  it("answers a refused save with its message and carries on", async () => {
    const response = await post({ ...SAVE, llm: { ...MODEL, baseURL: "x" } });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toMatch(
      /base URL/,
    );
    expect(readdirSync(dir)).toEqual([]);
    expect(restart).not.toHaveBeenCalled();
  });

  it("answers 500 when the file can't be written, and carries on", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    rmSync(dir, { recursive: true });
    const llm = { provider: "openai", apiKey: KEY };
    const response = await post({ ...SAVE, llm });
    expect(response.status).toBe(500);
    expect(await response.text()).toMatch(/couldn't be written/);
    expect(logged.mock.calls).toEqual([
      ["Failed to write the settings: Error ENOENT"],
    ]);
    expect(await read()).toMatchObject({ configured: false });
    expect(restart).not.toHaveBeenCalled();
  });

  it.each([
    ["{", 400],
    [null, 400],
    [{}, 400],
    [{ op: "drop" }, 400],
  ])("refuses %j", async (body, status) => {
    expect((await post(body)).status).toBe(status);
    expect(restart).not.toHaveBeenCalled();
  });

  it("refuses what isn't JSON", async () => {
    expect((await post(SAVE, "text/plain")).status).toBe(415);
  });

  it("isn't there without a store", async () => {
    setHost(defaults);
    expect((await post({ op: "read" })).status).toBe(404);
  });

  it("writes the key encrypted", async () => {
    await post({ ...SAVE, llm: { provider: "openai", apiKey: KEY } });
    expect(readFileSync(join(dir, "settings.json"), "utf8")).not.toContain(KEY);
  });
});
