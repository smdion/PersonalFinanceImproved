/**
 * The Part D tag through the real SQLite migrator: an install at the tag
 * before it gets the column with every saved person on Part D, as a pending
 * migration and in either squash replay, twice over; a person saved off
 * Part D since stays off through every replay; a row inserted without the
 * column is on Part D.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";
import { installSqliteBefore } from "./install-before";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";
const TAG = "0032_v0112_part_d";
/** Three invented adults. */
const IDS = [91, 92, 93];

describe("the Part D tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const open = () => {
    const db = new Database(process.env.SQLITE_PATH!);
    db.pragma("foreign_keys = ON");
    return db;
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-part-d-"));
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
    process.chdir(REPO);
    process.env = { ...env };
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** An install migrated to just before the tag, holding three people; the
   *  journal is then the shipped one, so the tag is pending. */
  function installBefore() {
    installSqliteBefore(dir, TAG);
    const db = open();
    for (const id of IDS)
      db.prepare(
        "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES (?, ?, '1955-01-01', ?)",
      ).run(id, `Invented ${id}`, id === IDS[0] ? 1 : 0);
    db.close();
  }

  const run = (statement: string) => {
    const db = open();
    db.exec(statement);
    db.close();
  };

  const enrolled = () => {
    const db = open();
    const got = db
      .prepare("SELECT medicare_part_d AS d FROM people ORDER BY id")
      .all() as { d: number }[];
    db.close();
    return got.map((r) => r.d);
  };

  it("adds the column with every saved person on Part D, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(enrolled()).toEqual([1, 1, 1]);
    runSQLite();
    expect(enrolled()).toEqual([1, 1, 1]);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])(
    "a squash replay (%s) twice over keeps a person saved off Part D",
    (_, damage) => {
      installBefore();
      runSQLite();
      run(`UPDATE people SET medicare_part_d = 0 WHERE id = ${IDS[1]}`);
      for (let replay = 0; replay < 2; replay++) {
        run(damage);
        runSQLite();
        expect(enrolled()).toEqual([1, 0, 1]);
      }
    },
  );

  it("a person inserted without the column is on Part D", () => {
    installBefore();
    runSQLite();
    run(
      "INSERT INTO people (id, name, date_of_birth) VALUES (94, 'Invented 94', '1990-01-01')",
    );
    expect(enrolled()).toEqual([1, 1, 1, 1]);
  });
});
