/**
 * An install at an older tag on SQLite runs the migrator's schema step
 * alone: the tables up to the tag, none of today's reference data. The full
 * run then reconciles it, as on PostgreSQL (install-before.ts).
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
const TAG = "0025_v0112_limit_value";

describe("an install before a tag on SQLite", () => {
  let dir: string;
  const env = { ...process.env };
  const count = (table: string) => {
    const db = new Database(process.env.SQLITE_PATH!);
    const n = (
      db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }
    ).n;
    db.close();
    return n;
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-install-before-sqlite-"));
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

  it("holds the schema up to the tag and no reference data, and the full run reconciles it", () => {
    const journal = path.join(dir, FOLDER, "meta", "_journal.json");
    const shipped = fs.readFileSync(journal, "utf8");
    const tags = installSqliteBefore(dir, TAG);
    expect(fs.readFileSync(journal, "utf8")).toBe(shipped);
    expect(count("__drizzle_migrations")).toBe(tags);
    expect(count("contribution_limits")).toBe(0);
    runSQLite();
    expect(count("contribution_limits")).toBeGreaterThan(0);
  });
});
