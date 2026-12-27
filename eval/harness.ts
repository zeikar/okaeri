/**
 * Runs one scenario (scenario.ts) the way the app runs: the server's own
 * app on a database in memory and a clock of its own, and Charivo's brain,
 * headless, in place of the browser. Her lines come from the configured
 * model, through the prompt the chat route builds.
 */
import {
  createCharivo,
  type BrainInput,
  type ConversationBrain,
  type LLMCallInput,
  type LLMMessage,
  type LLMToolResponse,
} from "@charivo/core";
import { createCascadeBrain, createLLMManager } from "@charivo/llm";

import { MAX_HISTORY_TURNS } from "../src/app/api/chat-limits";
import type { LLMConfig } from "../src/app/api/llm-config";
import { boundReply } from "../src/app/api/reply-budget";
import { heardLine } from "../src/app/lib/server-reports";
import { getCharacter } from "../src/character";
import type { ChatInput, Timers } from "../src/conversation/conversations";
import { formatLocalTime } from "../src/llm/reply-json";
import { createApp, type App } from "../src/server/app";
import { createProvider } from "../src/server/llm";
import { turnPrompt } from "../src/server/turn-prompt";
import type { EvalSet, Scenario } from "./scenario";

const MINUTE = 60_000;

/** Nothing closes a session on a timer here: a visit ends when it leaves. */
const noTimers: Timers = {
  setTimeout: () => 0,
  clearTimeout: () => {},
};

export type Line =
  | { who: "user"; text: string; at: number }
  | { who: "her"; text: string; at: number; spokeFirst: boolean }
  | { who: "quiet"; at: number };

export type Run = {
  /** This visit, as it went, as far as it got. */
  lines: Line[];
  /** What she was sent for each of her lines in this visit. */
  prompts: LLMMessage[][];
  /** What the earlier visits left her, after their closes. */
  memory: string;
};

/** Fails a scenario whose earlier visits didn't leave the threads it rests on. */
function checkOpens(app: App, scenario: Scenario): void {
  if (!scenario.opens) return;
  const threads = app.db
    .prepare(
      // As her context reads them: one expired by `now` isn't shown to her.
      "SELECT text, event_date AS date FROM threads WHERE closed_at IS NULL AND expires_at > ?",
    )
    .all(localTime(scenario.now)) as { text: string; date: string | null }[];
  for (const { about, date } of scenario.opens) {
    if (
      !threads.some(
        (t) =>
          t.date === date &&
          about.some((word) =>
            t.text.toLowerCase().includes(word.toLowerCase()),
          ),
      )
    ) {
      const found = threads
        .map((t) => `"${t.text}" (${t.date ?? "no date"})`)
        .join(", ");
      throw new Error(
        `Setup: no open thread about ${about.join("/")} dated ${date ?? "none"}, so the scenario's premise isn't there (the memory step left: ${found || "none"})`,
      );
    }
  }
}

/** Her greeting in a scripted visit, by its cue. */
function scriptedGreeting(
  cue: string,
  { wording: { cues } }: App,
  { greetings }: EvalSet,
): string {
  if (cue === cues.firstMeeting) return greetings.firstMeeting;
  if (cue.endsWith(cues.returnWithThread)) return greetings.withThread;
  return greetings.plain;
}
/** How long one scripted line takes, hers included. */
const LINE_MS = 80_000;

/**
 * Plays `scenario` into `run`, which keeps what got done if it fails partway.
 */
export async function runScenario(
  set: EvalSet,
  scenario: Scenario,
  config: LLMConfig,
  run: Run,
): Promise<void> {
  checkTimes(scenario);
  const clock = { now: localTime(scenario.now) };
  const app = createApp({
    databasePath: ":memory:",
    now: () => clock.now,
    timers: noTimers,
    // On whatever the settings say: the scenarios score her speaking first.
    speakFirst: () => true,
    weather: scenario.weather
      ? {
          current: async () => ({
            ...scenario.weather!,
            // Only the page's sky reads these.
            sunrise: 0,
            sunset: 0,
          }),
        }
      : null,
  });
  try {
    // Each earlier visit runs as one does, in a tab of its own: she greets
    // if the server says so, which raises and closes a thread as it would,
    // and every line goes through the route's steps. Only her lines are
    // scripted instead of asked of the model.
    for (const visit of scenario.past) {
      clock.now = localTime(visit.at);
      const script: string[] = [];
      const brain = headlessBrain(app, config, async () => {
        const reply = script.shift();
        if (reply === undefined) throw new Error("The script ran out");
        return reply;
      });
      const cue = await app.speaking.enter();
      if (cue !== null) {
        script.push(scriptedGreeting(cue, app, set));
        await say(app, brain, { kind: "direction", text: cue });
        clock.now += LINE_MS;
      }
      for (const [user, her] of visit.lines) {
        script.push(her);
        await say(app, brain, { kind: "user", text: user });
        clock.now += LINE_MS;
      }
      app.conversations.left();
      await app.closer.idle();
    }
    const stuck = app.db
      .prepare(
        "SELECT count(*) AS n FROM sessions WHERE ended_at IS NOT NULL AND memory_done_at IS NULL",
      )
      .get() as { n: number };
    if (stuck.n > 0) {
      throw new Error(
        `${stuck.n} earlier session(s) failed to close; the log above says why`,
      );
    }
    // Kept first: a setup failure's report shows what the memory step wrote.
    run.memory = memoryOf(app, clock.now);
    checkOpens(app, scenario);

    clock.now = localTime(scenario.now);
    const provider = createProvider(config);
    const brain = headlessBrain(app, config, async (prompt) => {
      // Without her context she answers blind, and the model would be
      // blamed for it.
      if (
        !prompt.some(
          (m) => m.role === "system" && m.content.startsWith(app.wording.now),
        )
      ) {
        throw new Error("Her context failed to build; the log above says why");
      }
      run.prompts.push(prompt);
      return (await provider.generateResponseWithTools!(prompt, [])).content;
    });
    for (const step of scenario.steps) {
      if ("enter" in step) {
        const cue = await app.speaking.enter();
        if (cue === null) {
          run.lines.push({ who: "quiet", at: clock.now });
          continue;
        }
        const text = await say(app, brain, { kind: "direction", text: cue });
        run.lines.push({ who: "her", text, at: clock.now, spokeFirst: true });
        clock.now += MINUTE;
        continue;
      }
      run.lines.push({ who: "user", text: step.user, at: clock.now });
      const text = await say(app, brain, { kind: "user", text: step.user });
      run.lines.push({ who: "her", text, at: clock.now, spokeFirst: false });
      clock.now += MINUTE;
    }
  } finally {
    app.db.close();
  }
}

/** Visits in order, each over before the next, and all before now. */
function checkTimes(scenario: Scenario): void {
  let free = Number.NEGATIVE_INFINITY;
  for (const visit of scenario.past) {
    const at = localTime(visit.at);
    if (at < free)
      throw new Error(`The visit at ${visit.at} overlaps the one before`);
    // Room for a greeting too.
    free = at + (visit.lines.length + 1) * LINE_MS;
  }
  if (localTime(scenario.now) < free) {
    throw new Error(`The last visit isn't over by ${scenario.now}`);
  }
}

/** `2026-12-18T20:00`, in the process's time zone (the user's). */
export function localTime(text: string): number {
  const at = new Date(text).getTime();
  if (Number.isNaN(at)) throw new Error(`Not a local time: ${text}`);
  return at;
}

export function showTime(at: number): string {
  return formatLocalTime(at);
}

/**
 * The browser's side: Charivo's manager and brain as useCompanion builds
 * them, with a client that does what the chat route does, minus HTTP, and
 * `generate` in place of the model.
 */
function headlessBrain(
  app: App,
  config: LLMConfig,
  generate: (prompt: LLMMessage[]) => Promise<string>,
): ConversationBrain {
  const respond = async (
    messages: LLMMessage[],
    callInput: LLMCallInput | undefined,
  ): Promise<LLMToolResponse> => {
    // What the chat route accepts (chat-request.ts).
    const type = callInput?.type;
    if (type !== "user" && type !== "direction" && type !== "event") {
      throw new Error(`Charivo sent an input the route refuses: ${type}`);
    }
    const input: ChatInput = { id: callInput!.id, type };
    const userLine = input.type === "user" ? messages.at(-1) : undefined;
    if (userLine) {
      app.conversations.userLine(input.id, userLine.content);
      app.speaking.userSpoke();
    }
    const prompt = await turnPrompt(app, messages, input, config.contextTokens);
    const message = boundReply(await generate(prompt));
    app.conversations.replyProduced(input, message);
    return { content: message };
  };
  const llm = createLLMManager(
    {
      call: async (messages, options) =>
        (await respond(messages, options?.input)).content,
      callWithTools: (messages, _tools, options) =>
        respond(messages, options?.input),
    },
    { maxHistoryTurns: MAX_HISTORY_TURNS },
  );
  const brain = createCascadeBrain(llm);
  createCharivo({ brain, character: getCharacter().character });
  return brain;
}

/** One line of hers, reported as the browser reports it once it settles. */
async function say(
  app: App,
  brain: ConversationBrain,
  input: BrainInput,
): Promise<string> {
  const turn = brain.submit(input);
  const result = await turn.done;
  const heard = heardLine(result);
  if (heard !== undefined) {
    app.speaking.settled(turn.id, app.conversations.settled(turn.id, heard));
  }
  if (result.status === "failed") throw result.error;
  return result.status === "silent" ? "" : result.text;
}

/** The memory items, summaries, open threads and requests, for the report. */
function memoryOf(app: App, now: number): string {
  const list = (sql: string, ...params: number[]) =>
    (app.db.prepare(sql).all(...params) as { line: string }[]).map(
      (r) => `- ${r.line}`,
    );
  return [
    "Memory items:",
    ...list("SELECT text AS line FROM memory_facts ORDER BY created_at"),
    "Summaries:",
    ...list(
      "SELECT summary AS line FROM sessions WHERE summary IS NOT NULL ORDER BY started_at",
    ),
    "Open threads:",
    ...list(
      "SELECT text || coalesce(' (' || event_date || ')', '') AS line FROM threads WHERE closed_at IS NULL AND expires_at > ? ORDER BY created_at",
      now,
    ),
    "Requests:",
    ...list(
      "SELECT text || CASE WHEN withdrawn_at IS NULL THEN '' ELSE ' (withdrawn)' END AS line FROM standing_requests ORDER BY created_at",
    ),
  ].join("\n");
}
