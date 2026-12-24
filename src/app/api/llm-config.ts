/**
 * The one LLM config every call uses (docs/design.md 3): OpenAI by default, or
 * any OpenAI-compatible server, such as a local model, when
 * `OKAERI_LLM_BASE_URL` is set. The names are the environment variables', but
 * what they hold is the host's: what Settings saved, mapped onto them
 * (`src/server/settings.ts`), or the environment itself.
 */
import { host } from "../../server/host";
import { CHAT_OPENAI_MODEL, CLIENT_LLM_TIMEOUT_MS } from "./chat-limits";

export interface LLMConfig {
  apiKey: string;
  /** Unset for OpenAI. */
  baseURL?: string;
  model: string;
  timeoutMs: number;
  /**
   * How many tokens the model takes in, prompt and reply together. The
   * budgets of the calls that close a session (memory, summary) come from it.
   */
  contextTokens: number;
}

/** The server's default bound on one LLM request. */
export const DEFAULT_LLM_TIMEOUT_MS = 30_000;
/**
 * The longest it can be set to: room for the request's trip and parsing, so
 * the server's timeout, with its clearer error, fires before the page gives
 * up.
 */
export const MAX_LLM_TIMEOUT_MS = CLIENT_LLM_TIMEOUT_MS - 10_000;

/**
 * Context sizes when `OKAERI_LLM_CONTEXT_TOKENS` is unset: a window any local
 * server gives (a server set smaller cuts the prompt silently), and well
 * under the OpenAI model's.
 */
export const DEFAULT_LOCAL_CONTEXT_TOKENS = 4_096;
export const DEFAULT_OPENAI_CONTEXT_TOKENS = 128_000;
/** Below this, a close's instructions leave no room for the conversation. */
export const MIN_CONTEXT_TOKENS = DEFAULT_LOCAL_CONTEXT_TOKENS;

export type LLMConfigResult =
  | { ok: true; config: LLMConfig }
  | { ok: false; error: string };

export function readLLMConfig(
  env: Record<string, string | undefined> = host().env(),
): LLMConfigResult {
  const baseURL = env.OKAERI_LLM_BASE_URL?.trim() || undefined;
  const model = env.OKAERI_LLM_MODEL?.trim() || undefined;

  let timeoutMs = DEFAULT_LLM_TIMEOUT_MS;
  const rawTimeout = env.OKAERI_LLM_TIMEOUT_MS?.trim();
  if (rawTimeout) {
    timeoutMs = Number(rawTimeout);
    if (
      !Number.isInteger(timeoutMs) ||
      timeoutMs <= 0 ||
      timeoutMs > MAX_LLM_TIMEOUT_MS
    ) {
      return {
        ok: false,
        error: `OKAERI_LLM_TIMEOUT_MS must be a whole number of ms up to ${MAX_LLM_TIMEOUT_MS}`,
      };
    }
  }

  let contextTokens: number | undefined;
  const rawContext = env.OKAERI_LLM_CONTEXT_TOKENS?.trim();
  if (rawContext) {
    contextTokens = Number(rawContext);
    if (
      !Number.isInteger(contextTokens) ||
      contextTokens < MIN_CONTEXT_TOKENS
    ) {
      return {
        ok: false,
        error: `OKAERI_LLM_CONTEXT_TOKENS must be a whole number of at least ${MIN_CONTEXT_TOKENS}`,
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
    return {
      ok: true,
      config: {
        apiKey,
        baseURL,
        model,
        timeoutMs,
        contextTokens: contextTokens ?? DEFAULT_LOCAL_CONTEXT_TOKENS,
      },
    };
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
    config: {
      apiKey,
      model: CHAT_OPENAI_MODEL,
      timeoutMs,
      contextTokens: contextTokens ?? DEFAULT_OPENAI_CONTEXT_TOKENS,
    },
  };
}
