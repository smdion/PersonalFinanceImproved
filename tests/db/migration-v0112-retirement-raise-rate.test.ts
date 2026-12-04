/**
 * The retirement raise-rate tag through the real SQLite migrator: an
 * install at the tag before it gets a per-person row for each person in a
 * profile with a settings row, each per-person row's raise rate set to what
 * the engine read (an added row also takes the household row's Rule of 55
 * setting), and the settings table loses salary_annual_increase and
 * rule_of_55_override; as a pending migration and in either squash replay,
 * twice over, and a later start writes nothing.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";
import {
  ADDED,
  PEOPLE,
  PERSON_ROWS,
  PROFILES,
  SETTINGS,
  TAG,
} from "./retirement-raise-rate-cases";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";
const num = (v: unknown) => (v == null ? null : Number(v));
const AFTER = {
  rates: PERSON_ROWS.map((c) => num(c.after)),
  added: ADDED.map((r) => ({ ...r, rate: num(r.rate) })),
  columns: [],
};

describe("the retirement raise-rate tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const journalPath = () => path.join(dir, FOLDER, "meta", "_journal.json");
  const open = () => new Database(process.env.SQLITE_PATH!);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-raise-rate-"));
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
    for (const p of PEOPLE)
      db.prepare(
        "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES (?, ?, '1980-01-01', ?)",
      ).run(p.id, p.name, p.primary ? 1 : 0);
    for (const p of PROFILES)
      db.prepare(
        "INSERT INTO retirement_profiles (id, name) VALUES (?, ?)",
      ).run(p.id, p.name);
    for (const s of SETTINGS)
      db.prepare(
        "INSERT INTO retirement_settings (id, profile_id, person_id, retirement_age, end_age, return_after_retirement, annual_inflation, salary_annual_increase, rule_of_55_override) VALUES (?, ?, ?, ?, ?, '0.05', '0.03', ?, ?)",
      ).run(
        s.id,
        s.profileId,
        s.personId,
        s.age,
        s.end,
        s.rate,
        s.rule55 ? 1 : 0,
      );
    for (const r of PERSON_ROWS)
      db.prepare(
        "INSERT INTO retirement_profile_people (id, profile_id, person_id, retirement_age, end_age, salary_annual_increase) VALUES (?, ?, ?, 60, 95, ?)",
      ).run(r.id, r.profileId, r.personId, r.before);
    db.close();
    fs.writeFileSync(journalPath(), shipped);
  }

  /** Each case's raise rate, the added rows, and the settings column. */
  const state = () => {
    const db = open();
    const rows = db
      .prepare(
        "SELECT id, profile_id AS profileId, person_id AS personId, retirement_age AS age, end_age AS end, salary_annual_increase AS rate, rule_of_55_override AS rule55 FROM retirement_profile_people ORDER BY profile_id, person_id",
      )
      .all() as {
      id: number;
      profileId: number;
      personId: number;
      age: number;
      end: number;
      rate: string | null;
      rule55: number | null;
    }[];
    const columns = (
      db.prepare("PRAGMA table_info(retirement_settings)").all() as {
        name: string;
      }[]
    )
      .map((c) => c.name)
      .filter((n) =>
        ["salary_annual_increase", "rule_of_55_override"].includes(n),
      );
    db.close();
    return {
      rates: PERSON_ROWS.map((c) => num(rows.find((r) => r.id === c.id)?.rate)),
      added: rows
        .filter((r) => !PERSON_ROWS.some((c) => c.id === r.id))
        .map(({ id: _id, ...r }) => ({
          ...r,
          rate: num(r.rate),
          rule55: r.rule55 === null ? null : r.rule55 === 1,
        })),
      columns,
    };
  };

  it("converts as a pending migration, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(state()).toEqual(AFTER);
    runSQLite();
    expect(state()).toEqual(AFTER);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])("a squash replay (%s) twice over keeps every rate", (_, damage) => {
    installBefore();
    runSQLite();
    for (let run = 0; run < 2; run++) {
      const db = open();
      db.exec(damage);
      db.close();
      runSQLite();
      expect(state()).toEqual(AFTER);
    }
  });
});
