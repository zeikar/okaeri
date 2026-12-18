import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { SCHEMA_VERSION, openDatabase, transaction } from "./sqlite";

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("openDatabase", () => {
  it("creates the file and its folder, and records the schema version", () => {
    dir = mkdtempSync(join(tmpdir(), "okaeri-db-"));
    const path = join(dir, ".data", "okaeri.db");
    openDatabase(path).close();

    const reopened = openDatabase(path);
    expect(reopened.prepare("PRAGMA user_version").get()).toEqual({
      user_version: SCHEMA_VERSION,
    });
    reopened.close();
  });

  it("refuses a database from a newer version of the app", () => {
    dir = mkdtempSync(join(tmpdir(), "okaeri-db-"));
    const path = join(dir, "okaeri.db");
    const newer = new DatabaseSync(path);
    newer.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    newer.close();

    expect(() => openDatabase(path)).toThrow(/schema version/);
  });
});

describe("transaction", () => {
  it("rolls back everything when the body throws", () => {
    const db = openDatabase(":memory:");
    expect(() =>
      transaction(db, () => {
        db.prepare(
          "INSERT INTO relationship (user_id, character_id) VALUES ('u', 'c')",
        ).run();
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(db.prepare("SELECT COUNT(*) AS n FROM relationship").get()).toEqual({
      n: 0,
    });
  });
});

describe("migrations", () => {
  it("brings a version 1 database up to date, keeping its rows", () => {
    dir = mkdtempSync(join(tmpdir(), "okaeri-db-"));
    const path = join(dir, "okaeri.db");
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE sessions (id TEXT PRIMARY KEY);
      INSERT INTO sessions VALUES ('s1');
      CREATE TABLE relationship (user_id TEXT, character_id TEXT);
      INSERT INTO relationship VALUES ('local', 'okaeri');
      PRAGMA user_version = 1;
    `);
    old.close();

    const db = openDatabase(path);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({
      user_version: SCHEMA_VERSION,
    });
    expect(db.prepare("SELECT id FROM sessions").all()).toEqual([{ id: "s1" }]);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM standing_requests").get(),
    ).toEqual({ n: 0 });
    // She was speaking first before the toggle existed.
    expect(db.prepare("SELECT speak_first FROM relationship").all()).toEqual([
      { speak_first: 1 },
    ]);
    db.close();
  });
});
