/**
 * The server's long-lived state: the database and what runs on it. Server-only.
 *
 * Built once per process on first use.
 */
import type { DatabaseSync } from "node:sqlite";

import {
  readLLMConfig,
  DEFAULT_LOCAL_CONTEXT_TOKENS,
} from "../app/api/llm-config";
import { getCharacter } from "../character";
import { closeBudgets } from "../conversation/budgets";
import { Conversations, type Timers } from "../conversation/conversations";
import { SpeakingFirst } from "../conversation/speaking-first";
import { SessionCloser } from "../conversation/session-closer";
import { openDatabase } from "../db/sqlite";
import { createLLMExtractor } from "../memory/llm-extractor";
import { SqliteMemory } from "../memory/sqlite-memory";
import type { Memory, MemoryScope } from "../memory/types";
import { host } from "./host";
import { speakFirstLockedOff, storedSpeakFirst } from "./memory-screen";
import { closingLLM } from "./llm";
import { endVisit } from "./visit";
import { wordingFor, type Wording } from "../conversation/wording";
import { readLocation, WeatherSource } from "./weather";

/** N in docs/design.md 4.1: a session ends this long after its last user line. */
export const SESSION_IDLE_MS = 30 * 60_000;
/** How long a close still running may hold her greeting at entry (4.3). */
export const ENTRY_CLOSE_WAIT_MS = 10_000;

/** One person uses an install; the id only keeps the tables multi-user shaped. */

export type App = {
  db: DatabaseSync;
  scope: MemoryScope;
  /** What the app tells her, in the language she speaks. */
  wording: Wording;
  /** The one clock: tests drive time through it (docs/design.md 3). */
  now: () => number;
  memory: Memory;
  conversations: Conversations;
  closer: SessionCloser;
  speaking: SpeakingFirst;
  /** The page that last claimed her, until its visit ends (visit.ts). */
  visit: string | null;
  /** The model calls in flight for her lines, by their input's id,
   * and for the face of the one she is saying (`FACE_CALL`). */
  chats: Map<string, AbortController>;
  /** The weather where the user is, when a location is set. */
  weather: Pick<WeatherSource, "current"> | null;
};

const realTimers: Timers = {
  setTimeout(callback, ms) {
    const handle = setTimeout(callback, ms);
    // A pending close must not keep a stopping server alive.
    handle.unref();
    return handle;
  },
  clearTimeout(handle) {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

let built: App | undefined;

export function getApp(): App {
  built ??= createApp({ weather: weatherFromEnv() });
  return built;
}

/** For main, which sees her window go. An app never built has no visit. */
export function endCurrentVisit(): void {
  if (built) endVisit(built);
}

export type AppOptions = {
  /** `:memory:` for a database that lives only as long as the app. */
  databasePath?: string;
  now?: () => number;
  timers?: Timers;
  /**
   * Whether she may speak first, read at each decision; by default the
   * settings sheet's toggle, unless `OKAERI_SPEAK_FIRST=off`.
   */
  speakFirst?: () => boolean;
  /** None by default: only the server reads `OKAERI_LOCATION`. */
  weather?: Pick<WeatherSource, "current"> | null;
};

/** The weather source `OKAERI_LOCATION` asks for, or none. */
function weatherFromEnv(): WeatherSource | null {
  try {
    const location = readLocation();
    return location ? new WeatherSource({ location, now: Date.now }) : null;
  } catch (error) {
    // She still talks without it; the log says why the sky is plain.
    console.error(error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * Builds the app. The server uses `getApp()`; the evaluation set builds its
 * own, on a database in memory and a clock of its own.
 */
export function createApp({
  databasePath = host().databasePath,
  now = Date.now,
  timers = realTimers,
  speakFirst,
  weather = null,
}: AppOptions = {}): App {
  // Each character remembers on its own: its folder's name is the scope.
  const { character, language } = getCharacter();
  const scope = { userId: "local", characterId: character.id };
  const wording = wordingFor(language);
  const db = openDatabase(databasePath);
  // A config that is wrong now fails each close call, which waits for it to
  // be fixed; until then the budgets assume a small local model. They are
  // read once: a changed context size applies after a restart.
  const llmConfig = readLLMConfig();
  const budgets = closeBudgets(
    llmConfig.ok
      ? llmConfig.config.contextTokens
      : DEFAULT_LOCAL_CONTEXT_TOKENS,
  );
  const memory = new SqliteMemory({
    db,
    extractor: createLLMExtractor(closingLLM),
    chunkTokens: budgets.chunkTokens,
    factTokens: budgets.factTokens,
    contextTokens: budgets.contextTokens,
    now,
  });
  const closer = new SessionCloser({
    db,
    scope,
    memory,
    llm: closingLLM,
    now,
    partTokens: budgets.partTokens,
    threadTokens: budgets.threadTokens,
  });
  const conversations = new Conversations({
    db,
    scope,
    now,
    timers,
    idleMs: SESSION_IDLE_MS,
    // Step 2 runs on after the request or timer that closed the session.
    onClosed: (sessionId) => void closer.close(sessionId),
  });
  const speaking = new SpeakingFirst({
    db,
    scope,
    now,
    timers,
    conversations,
    closer,
    cues: wording.cues,
    speakFirst:
      speakFirst ??
      (() => !speakFirstLockedOff() && storedSpeakFirst(db, scope)),
    closeWaitMs: ENTRY_CLOSE_WAIT_MS,
  });
  return {
    db,
    scope,
    wording,
    now,
    memory,
    conversations,
    closer,
    speaking,
    visit: null,
    chats: new Map(),
    weather,
  };
}
