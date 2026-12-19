/**
 * The app's LLM, on the one config every call uses (docs/design.md 3).
 * Server-only.
 */
import type { LLMProvider, LLMUsage } from "@charivo/core";
import { createOpenAILLMProvider } from "@charivo/server/openai";

import { readLLMConfig, type LLMConfig } from "../app/api/llm-config";

export function createProvider({
  apiKey,
  baseURL,
  model,
  timeoutMs,
}: LLMConfig) {
  // The SDK reads OPENAI_LOG when its client is built, and at `debug` it
  // prints provider error bodies itself; the provider config has no log option.
  process.env.OPENAI_LOG = "off";
  return createOpenAILLMProvider({
    apiKey,
    baseURL,
    model,
    timeoutMs,
    // OpenAI's gpt-5 models reject `temperature` unless reasoning is off; a
    // local server may not know the parameter, so it gets none.
    ...(baseURL ? {} : { reasoningEffort: "none" as const }),
    onUsage: logUsage,
  });
}

// Since this module was loaded, so a dev-server reload of it starts over.
let totalTokens = 0;

function logUsage(usage: LLMUsage): void {
  const { model, inputTokens, outputTokens, cachedInputTokens } = usage;
  const tokens = inputTokens + outputTokens;
  totalTokens += tokens;
  const cached =
    cachedInputTokens === undefined ? "" : ` (${cachedInputTokens} cached)`;
  console.log(
    `LLM usage: ${model} ${inputTokens} in${cached} + ${outputTokens} out = ${tokens} tokens (${totalTokens} in total)`,
  );
}

/** The shortest bound on one close call. */
export const CLOSE_MIN_TIMEOUT_MS = 120_000;

/** The config is wrong; the line logged before it names the setting. */
export class LLMConfigError extends Error {
  override name = "LLMConfigError";
}

/**
 * The LLM the calls that close a session use. It reads the config at each
 * call, as the chat route does, so a wrong config fails the call (counted
 * and retried) instead of the server.
 */
export const closingLLM: Pick<LLMProvider, "generateResponse"> = {
  generateResponse(messages, options) {
    const llm = readLLMConfig();
    if (!llm.ok) {
      console.error(llm.error);
      return Promise.reject(new LLMConfigError("The LLM config is invalid"));
    }
    // No browser waits on a close, so a slow local model gets longer.
    const timeoutMs = Math.max(llm.config.timeoutMs, CLOSE_MIN_TIMEOUT_MS);
    return createProvider({ ...llm.config, timeoutMs }).generateResponse(
      messages,
      options,
    );
  },
};
