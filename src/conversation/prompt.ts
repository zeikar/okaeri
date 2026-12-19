/**
 * The prompt the chat route sends (docs/design.md 3, 4.1): the browser's
 * messages, with her context added to its system message, her situation in
 * a system message just before the input, and the history cut to what the
 * context doesn't already cover and to the model's size.
 */
import type { LLMMessage } from "@charivo/core";

import { estimateTokens } from "../memory/tokens";

/** What a message costs beyond its text: its role and the chat markup. */
const MESSAGE_OVERHEAD_TOKENS = 4;

export type PromptOptions = {
  /** The context's stable part, for the system message (context.ts). */
  context: string;
  /** The part that changes every line, put just before the input. */
  situation: string;
  /**
   * How many of the browser's latest history lines the server still needs
   * sent: those of the sessions whose memory step hasn't finished. Older
   * lines are in the summaries now. Counts the user line just written.
   */
  liveLines: number;
  /** Whether the last message is the user line this request answers. */
  inputIsUserLine: boolean;
  /** The most the prompt may take, in estimated tokens. */
  budgetTokens: number;
};

export function assemblePrompt(
  messages: LLMMessage[],
  options: PromptOptions,
): LLMMessage[] {
  const leadingSystem =
    messages[0]?.role === "system" ? messages[0] : undefined;
  const rest = leadingSystem ? messages.slice(1) : messages;
  const input = rest.at(-1);
  let history = rest.slice(0, -1);

  // Charivo appends its marker descriptions to the system message; the
  // context goes after them, so they stay as they are.
  const systemText = [leadingSystem?.content, options.context]
    .filter((part) => part && part.trim() !== "")
    .join("\n\n");
  const system: LLMMessage = { role: "system", content: systemText };
  const situation: LLMMessage[] =
    options.situation.trim() === ""
      ? []
      : [{ role: "system", content: options.situation }];

  const keep = Math.max(
    0,
    options.liveLines - (options.inputIsUserLine ? 1 : 0),
  );
  if (keep < history.length) history = keep === 0 ? [] : history.slice(-keep);

  // The oldest lines go first when the model's context is full.
  const fixed =
    cost(system) +
    situation.reduce((sum, m) => sum + cost(m), 0) +
    (input ? cost(input) : 0);
  let used = fixed + history.reduce((sum, m) => sum + cost(m), 0);
  let drop = 0;
  while (drop < history.length && used > options.budgetTokens) {
    used -= cost(history[drop]!);
    drop += 1;
  }
  history = history.slice(drop);

  return [system, ...history, ...situation, ...(input ? [input] : [])];
}

function cost(message: LLMMessage): number {
  return estimateTokens(message.content) + MESSAGE_OVERHEAD_TOKENS;
}
