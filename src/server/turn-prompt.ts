/**
 * The prompt for one of her lines (docs/design.md 3, 4.1, 4.3): the browser's
 * messages with her context, her situation, and the history cut to what the
 * context doesn't already cover. The chat route and the evaluation set both
 * build it here. Server-only.
 */
import type { LLMMessage } from "@charivo/core";

import {
  buildContext,
  CHAT_REPLY_TOKENS,
  contextBudgets,
} from "../conversation/context";
import type { ChatInput } from "../conversation/conversations";
import { assemblePrompt } from "../conversation/prompt";
import type { App } from "./app";
import { errorKind } from "./error-kind";

/**
 * Call after the user line, if the input is one, is written. Her context
 * goes in fresh on every line, so a deletion applies from the next one;
 * without it she still answers, from the history that fits.
 */
export async function turnPrompt(
  app: App,
  messages: LLMMessage[],
  input: ChatInput,
  contextTokens: number,
): Promise<LLMMessage[]> {
  const promptOptions = {
    context: "",
    situation: "",
    // Counted before the context is read: a session summarized in between
    // then shows up twice, as its lines and its summary, not as neither.
    liveLines: Number.POSITIVE_INFINITY,
    inputIsUserLine: input.type === "user",
    budgetTokens: contextTokens - CHAT_REPLY_TOKENS,
  };
  let raiseThreadId: string | null = null;
  try {
    promptOptions.liveLines = app.conversations.liveLineCount();
    const cue = messages.at(-1);
    raiseThreadId =
      input.type === "direction" && cue
        ? app.speaking.cueAsked(input.id, cue.content)
        : null;
    const context = await buildContext(
      {
        db: app.db,
        scope: app.scope,
        memory: app.memory,
        wording: app.wording,
        now: app.now(),
        raiseThreadId,
        weather: await app.weather?.current(),
        underway: input.type === "user" && app.conversations.underway(),
      },
      contextBudgets(contextTokens),
    );
    promptOptions.context = context.text;
    promptOptions.situation = context.situation;
    // A thread she wasn't shown can't be raised, so it isn't closed.
    if (raiseThreadId !== null && !context.raised) {
      app.speaking.notRaised(input.id);
    }
  } catch (error) {
    console.error(`Failed to add her context: ${errorKind(error)}`);
    if (raiseThreadId !== null) app.speaking.notRaised(input.id);
  }
  return assemblePrompt(messages, promptOptions);
}
