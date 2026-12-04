/**
 * The limit-value tag through the real SQLite migrator: SQLite stores a
 * decimal as text, so the tag changes nothing there. It applies as a pending
 * migration and in either squash replay, twice over, and a limit of
 * $1,000,000 and every saved value keep their exact text.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";
const TAG = "0025_v0112_limit_value";
/** Invented limits in a year no tax-data file keys, so the reference
 *  reconcile leaves them alone. */
const SAVED: [string, string][] = [
  ["invented_edge", "999999.999999"],
  ["invented_limit", "23500.000000"],
  ["invented_million", "1000000.000000"],
  ["invented_rate", "0.370000"],
];

describe("the limit-value tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const journalPath = () => path.join(dir, FOLDER, "meta", "_journal.json");
  const open = () => new Database(process.env.SQLITE_PATH!);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-limit-value-"));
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

  /** An install migrated to just before the tag, holding the saved limits;
   *  the journal is then the shipped one, so the tag is pending. */
  function installBefore() {
    const shipped = fs.readFileSync(journalPath(), "utf8");
    const journal = JSON.parse(shipped) as { entries: { tag: string }[] };
    const at = journal.entries.findIndex((e) => e.tag === TAG);
    expect(at).toBeGreaterThan(0);
    journal.entries.splice(at);
    fs.writeFileSync(journalPath(), JSON.stringify(journal, null, 2));
    runSQLite();
    const db = open();
    const insert = db.prepare(
      "INSERT INTO contribution_limits (tax_year, limit_type, value) VALUES (1990, ?, ?)",
    );
    for (const [limitType, value] of SAVED) insert.run(limitType, value);
    db.close();
    fs.writeFileSync(journalPath(), shipped);
  }

  const saved = () => {
    const db = open();
    const got = db
      .prepare(
        "SELECT limit_type AS t, value AS v FROM contribution_limits WHERE tax_year = 1990 ORDER BY limit_type",
      )
      .all() as { t: string; v: string }[];
    db.close();
    return got.map((r) => [r.t, r.v]);
  };

  it("applies with every saved value unchanged, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(saved()).toEqual(SAVED);
    runSQLite();
    expect(saved()).toEqual(SAVED);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])("a squash replay (%s) twice over keeps every saved value", (_, damage) => {
    installBefore();
    runSQLite();
    for (let run = 0; run < 2; run++) {
      const db = open();
      db.exec(damage);
      db.close();
      runSQLite();
      expect(saved()).toEqual(SAVED);
    }
  });
});
