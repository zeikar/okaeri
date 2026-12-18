/**
 * The server's long-lived state: the database and what runs on it. Server-only.
 *
 * Built once per process on first use. It is kept on `globalThis` because the
 * dev server reloads route modules, and each reload would otherwise open the
 * file again and start a second idle timer. The flip side: an edit to what
 * is built here applies only after the dev server restarts.
 */
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { CHARACTER } from "../character";
import { Conversations, type Timers } from "../conversation/conversations";
import { openDatabase } from "../db/sqlite";

/** The database file, in the gitignored `.data/` folder. */
const DATABASE_PATH = join(process.cwd(), ".data", "okaeri.db");

/** N in docs/plan.md 4.1: a session ends this long after its last user line. */
export const SESSION_IDLE_MS = 30 * 60_000;

/** One person uses an install; the id only keeps the tables multi-user shaped. */
const SCOPE = { userId: "local", characterId: CHARACTER.id };

export type App = {
  db: DatabaseSync;
  conversations: Conversations;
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

const APP_KEY = Symbol.for("okaeri.app");

export function getApp(): App {
  const holder = globalThis as { [APP_KEY]?: App };
  holder[APP_KEY] ??= createApp();
  return holder[APP_KEY];
}

function createApp(): App {
  const db = openDatabase(DATABASE_PATH);
  const conversations = new Conversations({
    db,
    scope: SCOPE,
    now: Date.now,
    timers: realTimers,
    idleMs: SESSION_IDLE_MS,
  });
  return { db, conversations };
}
