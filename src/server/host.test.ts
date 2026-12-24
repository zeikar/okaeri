import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readLLMConfig } from "../app/api/llm-config";
import { loadCharacter } from "../character";
import { host, setHost } from "./host";
import { speakFirstLockedOff } from "./memory-screen";
import { readLocation } from "./weather";

describe("the host", () => {
  const defaults = host();
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "okaeri-host-"));
  });
  afterEach(() => {
    setHost(defaults);
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it("is the working directory and the live environment by default", () => {
    expect(host().resourcesDir).toBe(process.cwd());
    expect(host().databasePath).toBe(join(process.cwd(), ".data", "okaeri.db"));
    vi.stubEnv("OKAERI_LOCATION", "1,2");
    expect(readLocation()).toEqual({ latitude: 1, longitude: 2 });
  });

  it("places her resources and settings where it is told to", () => {
    const folder = join(dir, "characters", "mio");
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "mio.iki"), "");
    writeFileSync(
      join(folder, "character.json"),
      JSON.stringify({
        name: "Mio",
        localVoice: { voice: "vivian", language: "english" },
        model: "mio.iki",
      }),
    );
    const env = {
      OKAERI_CHARACTER: "mio",
      OKAERI_LLM_BASE_URL: "http://127.0.0.1:1/v1",
      OKAERI_LLM_MODEL: "told",
      OKAERI_LOCATION: "3,4",
      OKAERI_SPEAK_FIRST: "off",
    };
    setHost({ ...defaults, resourcesDir: dir, env: () => env });

    expect(loadCharacter().modelPath).toBe(join(folder, "mio.iki"));
    expect(readLLMConfig()).toMatchObject({ config: { model: "told" } });
    expect(readLocation()).toEqual({ latitude: 3, longitude: 4 });
    expect(speakFirstLockedOff()).toBe(true);
  });
});
