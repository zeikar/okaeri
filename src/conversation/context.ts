/**
 * What the chat route adds to the prompt on every request (docs/design.md 3):
 * what she remembers, the last conversations' summaries, the open threads
 * and the user's standing requests, then the time and how long it has been.
 * Read fresh each time, so a deletion applies from the next line.
 * Server-only.
 */
import type { DatabaseSync } from "node:sqlite";

import type { Weather } from "../server/weather";
import { formatLocalTime } from "../llm/reply-json";
import { estimateTokens, truncateToTokens } from "../memory/tokens";
import type { Memory, MemoryScope } from "../memory/types";
import type { Wording } from "./wording";

export type ContextBudgets = {
  recallTokens: number;
  summaryTokens: number;
  threadTokens: number;
  requestTokens: number;
};

/**
 * Her context in two parts. `text` changes only when a close finishes or
 * something is deleted, so it goes in the system message and the prompt's
 * start stays the same from line to line (a provider's prompt cache, a
 * local server's reused KV cache). `situation` changes every line (the
 * time, how long it has been, the thread to bring up now), so it goes last,
 * just before the input.
 */
export type BuiltContext = {
  text: string;
  situation: string;
  /** Whether the thread to raise is in `situation`. */
  raised: boolean;
};

/** Room for her reply in the chat call. */
export const CHAT_REPLY_TOKENS = 1_000;

/**
 * Shares of the model's context for each part, capped so a big hosted
 * context doesn't send thousands of tokens of memory on every line.
 */
export function contextBudgets(contextTokens: number): ContextBudgets {
  const room = Math.max(contextTokens - CHAT_REPLY_TOKENS, 1_000);
  return {
    recallTokens: Math.min(Math.floor(room * 0.15), 1_500),
    summaryTokens: Math.min(Math.floor(room * 0.1), 1_200),
    threadTokens: Math.min(Math.floor(room * 0.05), 400),
    requestTokens: Math.min(Math.floor(room * 0.05), 500),
  };
}

/** Less than this since the last conversation is "a short while". */
const SHORT_GAP_MS = 3 * 60 * 60_000;

/** Local hours when it is late for the user. */
const LATE_FROM = 22;
const LATE_UNTIL = 6;
/** Later than this they may as well have just got up. */
const STILL_UP_UNTIL = 4;
/** A line in a list costs its date and markup beyond its text. */
const ITEM_OVERHEAD_TOKENS = 8;

export async function buildContext(
  deps: {
    db: DatabaseSync;
    scope: MemoryScope;
    memory: Memory;
    /** In the language she speaks. */
    wording: Wording;
    now: number;
    /** The thread her cue asks her to bring up now (4.3). */
    raiseThreadId?: string | null;
    /** The weather where the user is, when it is known. */
    weather?: Weather | null;
    /** The user is answering in a conversation that has begun. */
    underway?: boolean;
  },
  budgets: ContextBudgets,
): Promise<BuiltContext> {
  const { db, scope, memory, wording, now } = deps;
  const raiseThreadId = deps.raiseThreadId ?? null;
  const sections: string[] = [];

  // Shown oldest first, not in score order: recency scores all shrink as
  // time passes, so their order would drift and change the prompt's start.
  const notes = (
    await memory.recall(scope, { now, budgetTokens: budgets.recallTokens })
  ).sort((a, b) => a.createdAt - b.createdAt);
  const summaries = within(
    db
      .prepare(
        `SELECT summary AS text, started_at AS at FROM sessions
         WHERE user_id = ? AND character_id = ? AND summary IS NOT NULL
         ORDER BY started_at DESC`,
      )
      .all(scope.userId, scope.characterId) as { text: string; at: number }[],
    budgets.summaryTokens,
  ).reverse();
  const openThreads = db
    .prepare(
      `SELECT id, text, event_date AS date FROM threads
       WHERE user_id = ? AND character_id = ? AND closed_at IS NULL
         AND expires_at > ?
       ORDER BY created_at DESC`,
    )
    .all(scope.userId, scope.characterId, now) as {
    id: string;
    text: string;
    date: string | null;
  }[];
  const threads = within(openThreads, budgets.threadTokens);
  const raise = openThreads.find((t) => t.id === raiseThreadId);
  const requests = within(
    db
      .prepare(
        `SELECT text FROM standing_requests
         WHERE user_id = ? AND character_id = ? AND withdrawn_at IS NULL
         ORDER BY created_at DESC, rowid DESC`,
      )
      .all(scope.userId, scope.characterId) as { text: string }[],
    budgets.requestTokens,
    // Never cut: the end of a request can turn it around.
    { cut: false },
  );

  if (notes.length + summaries.length + threads.length > 0) {
    const memoryLines = [wording.remember, ...wording.rememberRules];
    if (notes.length > 0) {
      memoryLines.push(
        wording.aboutThem,
        ...notes.map(
          (note) => `- (${day(note.createdAt)}) ${oneLine(note.text)}`,
        ),
      );
    }
    if (summaries.length > 0) {
      memoryLines.push(
        wording.lastConversations,
        ...summaries.map((s) => `- ${day(s.at)}: ${oneLine(s.text)}`),
      );
    }
    if (threads.length > 0) {
      memoryLines.push(
        wording.openThreads,
        ...threads.map((t) => threadLine(t, wording)),
      );
    }
    sections.push(memoryLines.join("\n"));
  }

  if (requests.length > 0) {
    sections.push(
      [
        wording.requests,
        wording.requestsRule,
        ...requests.map((r) => `- "${oneLine(r.text)}"`),
      ].join("\n"),
    );
  }

  let situationText = situation(db, scope, wording, now, deps.weather ?? null);
  if (deps.underway) situationText += `\n${wording.underway}`;
  if (raise) {
    situationText += ["", wording.bringUp, threadLine(raise, wording)].join(
      "\n",
    );
  }
  return {
    text: sections.join("\n\n"),
    situation: situationText,
    raised: !!raise,
  };
}

function threadLine(
  t: { text: string; date: string | null },
  { threadDay }: Wording,
): string {
  return `- ${oneLine(t.text)}${t.date ? threadDay(t.date) : ""}`;
}

/** The time, and how long since the last conversation ended. */
function situation(
  db: DatabaseSync,
  scope: MemoryScope,
  wording: Wording,
  now: number,
  weather: Weather | null,
): string {
  const hour = new Date(now).getHours();
  const timeNote =
    hour < STILL_UP_UNTIL
      ? wording.smallHours
      : hour >= LATE_FROM || hour < LATE_UNTIL
        ? wording.late
        : wording.notLate;
  const lines = [
    wording.now,
    wording.localTime(formatLocalTime(now)) + timeNote,
  ];
  if (weather) lines.push(wording.weather(weather));
  const row = db
    .prepare(
      `SELECT last_seen_at FROM relationship
       WHERE user_id = ? AND character_id = ?`,
    )
    .get(scope.userId, scope.characterId) as
    | { last_seen_at: number | null }
    | undefined;
  const lastSeen = row?.last_seen_at ?? null;
  lines.push(
    lastSeen === null
      ? wording.neverMet
      : wording.lastEnded(now - lastSeen, formatLocalTime(lastSeen)),
  );
  // Without it a model reads "I'm off to bed" in the last lines and asks
  // how they slept, minutes later.
  if (lastSeen !== null && now - lastSeen < SHORT_GAP_MS) {
    lines.push(wording.shortGap);
  }
  return lines.join("\n");
}

function day(at: number): string {
  return formatLocalTime(at).slice(0, 14);
}

/** A stored text on one list line: its line breaks would start new items. */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The items in the order given (newest first) that fit `budget`. Each is cut
 * to half of it first, so the newest always shows and leaves room; one too
 * big for the room left is skipped, so it doesn't hide the shorter ones.
 */
function within<T extends { text: string }>(
  items: T[],
  budget: number,
  { cut = true } = {},
): T[] {
  const most = cut
    ? Math.floor(budget / 2) - ITEM_OVERHEAD_TOKENS
    : Number.POSITIVE_INFINITY;
  if (most <= 1) return [];
  const kept: T[] = [];
  let used = 0;
  for (const item of items) {
    const text =
      estimateTokens(item.text) > most
        ? `${truncateToTokens(item.text, most - 1)}…`
        : item.text;
    const cost = estimateTokens(text) + ITEM_OVERHEAD_TOKENS;
    if (used + cost > budget) continue;
    kept.push({ ...item, text });
    used += cost;
  }
  return kept;
}
