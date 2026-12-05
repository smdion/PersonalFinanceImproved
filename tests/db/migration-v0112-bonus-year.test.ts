/**
 * The bonus-year tag through the real SQLite migrator: an install at the tag before it gets each
 * set bonus stored as an amount alone given the upgrade day's year (the household zone's); as a
 * pending migration and in either squash replay, twice over, and a later start writes nothing.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";
import { JOB_IDS, PROFILES, TAG, ZONE_SETTING } from "./bonus-year-cases";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";
const UPGRADE_DAY = new Date("2027-06-15T12:00:00Z");
const AFTER = PROFILES.map((p) => p.after(2027));

describe("the bonus-year tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const journalPath = () => path.join(dir, FOLDER, "meta", "_journal.json");
  const open = () => new Database(process.env.SQLITE_PATH!);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: UPGRADE_DAY });
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-bonus-year-"));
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
    const shipped = fs.readFileSync(journalPath(), "utf8");
    const journal = JSON.parse(shipped) as { entries: { tag: string }[] };
    const at = journal.entries.findIndex((e) => e.tag === TAG);
    expect(at).toBeGreaterThan(0);
    journal.entries.splice(at);
    fs.writeFileSync(journalPath(), JSON.stringify(journal, null, 2));
    runSQLite();
    const db = open();
    db.prepare(
      "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES (1, 'Invented', '1980-01-01', 1)",
    ).run();
    for (const id of JOB_IDS)
      db.prepare(
        "INSERT INTO jobs (id, person_id, employer_name, start_date, is_speculative) VALUES (?, 1, ?, '2020-01-01', 0)",
      ).run(id, `Invented ${id}`);
    for (const p of PROFILES)
      db.prepare(
        "INSERT INTO salary_profiles (id, name, salaries) VALUES (?, ?, ?)",
      ).run(p.id, p.name, JSON.stringify(p.before));
    db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)").run(
      ZONE_SETTING.key,
      JSON.stringify(ZONE_SETTING.value),
    );
    db.close();
    fs.writeFileSync(journalPath(), shipped);
  }

  /** Each profile's entries, as stored. */
  const salaries = () => {
    const db = open();
    const got = PROFILES.map((p) => {
      const row = db
        .prepare("SELECT salaries FROM salary_profiles WHERE id = ?")
        .get(p.id) as { salaries: string };
      const parsed: unknown = JSON.parse(row.salaries);
      return parsed;
    });
    db.close();
    return got;
  };

  it("converts as a pending migration, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(salaries()).toEqual(AFTER);
    runSQLite();
    expect(salaries()).toEqual(AFTER);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])(
    "a squash replay (%s) twice over keeps every set bonus and year",
    (_, damage) => {
      installBefore();
      runSQLite();
      for (let run = 0; run < 2; run++) {
        // A later year (no re-dating), and a new backup file name each run.
        vi.setSystemTime(new Date(`2028-06-15T12:0${run}:00Z`));
        const db = open();
        db.exec(damage);
        db.close();
        runSQLite();
        expect(salaries()).toEqual(AFTER);
      }
    },
  );
});
