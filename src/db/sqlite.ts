/**
 * The database file and its schema. Server-only.
 *
 * The app's tables are versioned with `PRAGMA user_version`. A `Memory`
 * backend creates its own tables (docs/design.md 3: memory is swappable), so
 * they are not in this schema.
 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const SCHEMA_VERSION = 3;

/** Opens (creating if needed) the database at `path`, or in memory for ":memory:". */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    // A route and a close running in the same process share this one
    // connection; the timeout covers a second process on the same file.
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA secure_delete = ON");
    if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
    migrate(db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function migrate(db: DatabaseSync): void {
  if (schemaVersion(db) === SCHEMA_VERSION) return;
  transaction(db, () => {
    // Read again under the write lock: another process may have just
    // migrated it.
    const version = schemaVersion(db);
    if (version > SCHEMA_VERSION) {
      throw new Error(
        `The database has schema version ${version}, and this app knows ${SCHEMA_VERSION}`,
      );
    }
    for (const step of MIGRATIONS.slice(version)) db.exec(step);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

function schemaVersion(db: DatabaseSync): number {
  const row = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  return row.user_version;
}

// Times are epoch milliseconds. A session is open while `ended_at` is null;
// at most one is open per user and character.
const SCHEMA_V1 = `
  CREATE TABLE sessions (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL,
    character_id    TEXT NOT NULL,
    started_at      INTEGER NOT NULL,
    last_user_at    INTEGER NOT NULL,
    ended_at        INTEGER,
    summary         TEXT,
    memory_done_at  INTEGER,
    memory_failures INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX sessions_one_open
    ON sessions (user_id, character_id) WHERE ended_at IS NULL;
  CREATE INDEX sessions_scope ON sessions (user_id, character_id, started_at);

  CREATE TABLE turns (
    id         TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text       TEXT NOT NULL,
    at         INTEGER NOT NULL,
    input_id   TEXT
  );
  CREATE INDEX turns_session ON turns (session_id, at);
  CREATE UNIQUE INDEX turns_input
    ON turns (session_id, input_id) WHERE input_id IS NOT NULL;

  CREATE TABLE held_lines (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL,
    character_id TEXT NOT NULL,
    text         TEXT NOT NULL,
    at           INTEGER NOT NULL
  );

  CREATE TABLE pending_replies (
    user_id      TEXT NOT NULL,
    character_id TEXT NOT NULL,
    input_id     TEXT NOT NULL,
    input_type   TEXT NOT NULL,
    session_id   TEXT,
    text         TEXT NOT NULL,
    at           INTEGER NOT NULL,
    PRIMARY KEY (user_id, character_id, input_id)
  );

  CREATE TABLE threads (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL,
    character_id      TEXT NOT NULL,
    text              TEXT NOT NULL,
    source_session_id TEXT REFERENCES sessions (id) ON DELETE SET NULL,
    event_date        TEXT,
    expires_at        INTEGER NOT NULL,
    created_at        INTEGER NOT NULL,
    closed_at         INTEGER
  );
  CREATE INDEX threads_scope ON threads (user_id, character_id, closed_at);

  CREATE TABLE relationship (
    user_id       TEXT NOT NULL,
    character_id  TEXT NOT NULL,
    last_seen_at  INTEGER,
    last_entry_at INTEGER,
    session_count INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, character_id)
  );
`;

// Things the user asked her to keep doing ("call me X", "keep it short"),
// quoted as they said them, until they take one back.
const SCHEMA_V2 = `
  CREATE TABLE standing_requests (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL,
    character_id      TEXT NOT NULL,
    text              TEXT NOT NULL,
    source_session_id TEXT REFERENCES sessions (id) ON DELETE SET NULL,
    created_at        INTEGER NOT NULL,
    withdrawn_at      INTEGER
  );
  CREATE INDEX standing_requests_scope
    ON standing_requests (user_id, character_id, withdrawn_at);
`;

// Whether she may speak first, set in the settings sheet (docs/design.md 4.3).
const SCHEMA_V3 = `
  ALTER TABLE relationship ADD COLUMN speak_first INTEGER NOT NULL DEFAULT 1;
`;

/** Each step takes the schema from its index to the next version. */
const MIGRATIONS = [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3];

/** Runs `body` in one transaction, taking the write lock up front, since a body reads before it writes. */
export function transaction<T>(db: DatabaseSync, body: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = body();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // A failed COMMIT may have rolled back already; the error that counts
      // is the one rethrown below. (`isTransaction` would say, but only from
      // Node 22.16.)
    }
    throw error;
  }
}
