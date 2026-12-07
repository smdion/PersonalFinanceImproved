/**
 * The JSON-quote tag through the real SQLite migrator: an install at the tag before it, holding
 * text that isn't JSON in a setting's value, a change-log value and an object column, gets each
 * as JSON text; as a pending migration and in either squash replay, twice over, and a later
 * start writes nothing.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";
import { installSqliteBefore } from "./install-before";
import { AFTER, TAG, storedBefore } from "./sqlite-json-quote-cases";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";
const UPGRADE_DAY = new Date("2027-06-15T12:00:00Z");

describe("the JSON-quote tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const open = () => new Database(process.env.SQLITE_PATH!);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: UPGRADE_DAY });
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-json-quote-"));
    fs.cpSync(path.join(REPO, FOLDER), path.join(dir, FOLDER), {
      recursive: true,
    });
    for (const data of ["tax-data", "reference-data"])
      fs.symlinkSync(path.join(REPO, data), path.join(dir, data));
    process.env.SQLITE_PATH = path.join(dir, "ledgr.db");
    process.env.LEDGR_BACKUP_DIR = path.join(dir, "backups");
    delete process.env.LEDGR_SKIP_PREMIGRATION_BACKUP;
    process.chdir(dir);
  });
  afterEach(() => {
    vi.useRealTimers();
    process.chdir(REPO);
    process.env = { ...env };
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** An install migrated to just before the tag, holding the invented
   *  rows; the journal is then the shipped one, so the tag is pending. */
  function installBefore() {
    installSqliteBefore(dir, TAG);
    const db = open();
    for (const [table, rows] of Object.entries(storedBefore()))
      for (const row of rows) {
        const columns = Object.keys(row);
        db.prepare(
          `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
        ).run(...Object.values(row));
      }
    db.close();
  }

  /** Each table's JSON columns as stored, as `AFTER` lists them. */
  const stored = () => {
    const db = open();
    const got = Object.fromEntries(
      Object.entries(AFTER).map(([table, rows]) => [
        table,
        rows.map((want) =>
          db
            .prepare(
              `SELECT ${Object.keys(want).join(", ")} FROM ${table} WHERE id = ?`,
            )
            .get(want.id),
        ),
      ]),
    );
    db.close();
    return got;
  };

  it("converts as a pending migration, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(stored()).toEqual(AFTER);
    runSQLite();
    expect(stored()).toEqual(AFTER);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])("a squash replay (%s) twice over keeps every value", (_, damage) => {
    installBefore();
    runSQLite();
    for (let run = 0; run < 2; run++) {
      // A new backup file name each run.
      vi.setSystemTime(new Date(`2028-06-15T12:0${run}:00Z`));
      const db = open();
      db.exec(damage);
      db.close();
      runSQLite();
      expect(stored()).toEqual(AFTER);
    }
  });
});
