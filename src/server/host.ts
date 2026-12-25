/**
 * What the process running her knows and the rest of the server can't: where
 * her resources and database are, and which settings apply. Server-only.
 */
import { join } from "node:path";

import type { SettingsStore } from "./settings";

export type Host = {
  /** Where `characters/`, `vision/` and `node_modules/` are. */
  resourcesDir: string;
  /** The database file; by default in the gitignored `.data/` folder. */
  databasePath: string;
  /** The settings, under the environment variables' names. */
  env: () => Record<string, string | undefined>;
  /** The script her voice runs in; none under tests and `pnpm eval`. */
  voiceWorker?: string;
  /** What the settings sheet saves; none under tests and `pnpm eval`. */
  settings?: SettingsStore;
  /** Starts her again, once the answer to the save that asked has gone out. */
  restart?: () => void;
  /** A newer version, downloaded; installing it restarts her. */
  update?: { version: string; install: () => void };
};

let current: Host = {
  resourcesDir: process.cwd(),
  databasePath: join(process.cwd(), ".data", "okaeri.db"),
  // Read on each call: tests and `pnpm eval` change it as they run.
  env: () => process.env,
};

export function host(): Host {
  return current;
}

export function setHost(next: Host): void {
  current = next;
}
