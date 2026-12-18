import { describe, expect, it } from "vitest";
import { CHAT_OPENAI_MODEL, CLIENT_LLM_TIMEOUT_MS } from "./chat-limits";
import {
  DEFAULT_LLM_TIMEOUT_MS,
  DEFAULT_LOCAL_CONTEXT_TOKENS,
  DEFAULT_OPENAI_CONTEXT_TOKENS,
  readLLMConfig,
} from "./llm-config";

describe("readLLMConfig", () => {
  it("uses OpenAI with the pinned model when no base URL is set", () => {
    expect(readLLMConfig({ OPENAI_API_KEY: "sk" })).toEqual({
      ok: true,
      config: {
        apiKey: "sk",
        model: CHAT_OPENAI_MODEL,
        timeoutMs: DEFAULT_LLM_TIMEOUT_MS,
        contextTokens: DEFAULT_OPENAI_CONTEXT_TOKENS,
      },
    });
  });

  it("needs a key for OpenAI", () => {
    expect(readLLMConfig({})).toMatchObject({ ok: false });
  });

  it("uses a local server with a placeholder key and the named model", () => {
    expect(
      readLLMConfig({
        OKAERI_LLM_BASE_URL: "http://127.0.0.1:11434/v1",
        OKAERI_LLM_MODEL: "qwen3:8b",
        OKAERI_LLM_TIMEOUT_MS: "120000",
      }),
    ).toEqual({
      ok: true,
      config: {
        apiKey: "local",
        baseURL: "http://127.0.0.1:11434/v1",
        model: "qwen3:8b",
        timeoutMs: 120_000,
        contextTokens: DEFAULT_LOCAL_CONTEXT_TOKENS,
      },
    });
  });

  it("never sends the OpenAI key to another server", () => {
    const server = {
      OPENAI_API_KEY: "sk-openai",
      OKAERI_LLM_BASE_URL: "http://127.0.0.1:11434/v1",
      OKAERI_LLM_MODEL: "qwen3:8b",
    };
    expect(readLLMConfig(server)).toMatchObject({
      config: { apiKey: "local" },
    });
    expect(
      readLLMConfig({ ...server, OKAERI_LLM_API_KEY: "sk-other" }),
    ).toMatchObject({ config: { apiKey: "sk-other" } });
  });

  it("needs a model for a local server", () => {
    expect(
      readLLMConfig({ OKAERI_LLM_BASE_URL: "http://127.0.0.1:11434/v1" }),
    ).toMatchObject({ ok: false });
  });

  it.each(["OKAERI_LLM_MODEL", "OKAERI_LLM_MODEL with a blank base URL"])(
    "refuses %s without a base URL, so OpenAI never gets the chat",
    (label) => {
      expect(
        readLLMConfig({
          OPENAI_API_KEY: "sk",
          OKAERI_LLM_MODEL: "qwen2.5:7b",
          ...(label.includes("blank") ? { OKAERI_LLM_BASE_URL: "   " } : {}),
        }),
      ).toEqual({
        ok: false,
        error: "OKAERI_LLM_MODEL is set but OKAERI_LLM_BASE_URL is not",
      });
    },
  );

  it("accepts a timeout with room under the browser's", () => {
    expect(
      readLLMConfig({
        OPENAI_API_KEY: "sk",
        OKAERI_LLM_TIMEOUT_MS: String(CLIENT_LLM_TIMEOUT_MS - 10_000),
      }),
    ).toMatchObject({ ok: true });
  });

  it.each(["abc", "0", "-5", "1.5", String(CLIENT_LLM_TIMEOUT_MS - 9_999)])(
    "refuses a timeout of %s",
    (value) => {
      expect(
        readLLMConfig({ OPENAI_API_KEY: "sk", OKAERI_LLM_TIMEOUT_MS: value }),
      ).toMatchObject({ ok: false });
    },
  );

  it("takes the model's context size from the environment", () => {
    expect(
      readLLMConfig({
        OPENAI_API_KEY: "sk",
        OKAERI_LLM_CONTEXT_TOKENS: "32768",
      }),
    ).toMatchObject({ ok: true, config: { contextTokens: 32_768 } });
  });

  it.each(["abc", "4095", "8192.5"])(
    "refuses a context size of %s",
    (value) => {
      expect(
        readLLMConfig({
          OPENAI_API_KEY: "sk",
          OKAERI_LLM_CONTEXT_TOKENS: value,
        }),
      ).toMatchObject({ ok: false });
    },
  );
});
