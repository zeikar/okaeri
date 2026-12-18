/**
 * The one LLM config every call uses (docs/plan.md 3), read from the server's
 * environment: OpenAI by default, or any OpenAI-compatible server, such as a
 * local model, when `OKAERI_LLM_BASE_URL` is set.
 */
import { CHAT_OPENAI_MODEL, CLIENT_LLM_TIMEOUT_MS } from "./chat-limits";

export interface LLMConfig {
  apiKey: string;
  /** Unset for OpenAI. */
  baseURL?: string;
  model: string;
  timeoutMs: number;
}

/** The server's default bound on one LLM request. */
export const DEFAULT_LLM_TIMEOUT_MS = 30_000;

export type LLMConfigResult =
  | { ok: true; config: LLMConfig }
  | { ok: false; error: string };

export function readLLMConfig(
  env: Record<string, string | undefined> = process.env,
): LLMConfigResult {
  const baseURL = env.OKAERI_LLM_BASE_URL?.trim() || undefined;
  const model = env.OKAERI_LLM_MODEL?.trim() || undefined;

  // Room for the request's trip and parsing, so the server's timeout, with
  // its clearer error, fires before the browser gives up.
  const maxTimeoutMs = CLIENT_LLM_TIMEOUT_MS - 10_000;
  let timeoutMs = DEFAULT_LLM_TIMEOUT_MS;
  const rawTimeout = env.OKAERI_LLM_TIMEOUT_MS?.trim();
  if (rawTimeout) {
    timeoutMs = Number(rawTimeout);
    if (
      !Number.isInteger(timeoutMs) ||
      timeoutMs <= 0 ||
      timeoutMs > maxTimeoutMs
    ) {
      return {
        ok: false,
        error: `OKAERI_LLM_TIMEOUT_MS must be a whole number of ms up to ${maxTimeoutMs}`,
      };
    }
  }

  if (baseURL) {
    if (!model) {
      return {
        ok: false,
        error: "OKAERI_LLM_MODEL is required with OKAERI_LLM_BASE_URL",
      };
    }
    // Never OPENAI_API_KEY: the OpenAI key stays with OpenAI. A local server
    // checks no key, but the SDK needs a non-empty one.
    const apiKey = env.OKAERI_LLM_API_KEY?.trim() || "local";
    return { ok: true, config: { apiKey, baseURL, model, timeoutMs } };
  }

  // A model named for a local server, with its URL missing or mistyped, must
  // not send the conversation to OpenAI instead.
  if (model) {
    return {
      ok: false,
      error: "OKAERI_LLM_MODEL is set but OKAERI_LLM_BASE_URL is not",
    };
  }
  const apiKey = env.OPENAI_API_KEY?.trim() || undefined;
  if (!apiKey) {
    return {
      ok: false,
      error:
        "OPENAI_API_KEY is not set, nor OKAERI_LLM_BASE_URL (see .env.example)",
    };
  }
  return {
    ok: true,
    config: { apiKey, model: CHAT_OPENAI_MODEL, timeoutMs },
  };
}
