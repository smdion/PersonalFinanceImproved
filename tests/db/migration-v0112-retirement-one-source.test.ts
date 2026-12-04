/**
 * The retirement one-source tag through the real SQLite migrator: an
 * install at the tag before it gets each empty per-person Rule of 55
 * setting filled from its profile's household settings row, the settings
 * table loses raises_during_retirement and rule_of_55_override, and
 * people.spouse_person_id gets its index; as a pending migration and in
 * either squash replay, twice over, and a later start writes nothing.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";
import {
  PEOPLE,
  PERSON_ROWS,
  PROFILES,
  SETTINGS,
  TAG,
} from "./retirement-one-source-cases";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";
const AFTER = PERSON_ROWS.map((c) => c.after);

describe("the retirement one-source tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const journalPath = () => path.join(dir, FOLDER, "meta", "_journal.json");
  const open = () => new Database(process.env.SQLITE_PATH!);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-one-source-"));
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
        "INSERT INTO retirement_settings (id, profile_id, person_id, retirement_age, end_age, return_after_retirement, annual_inflation, salary_annual_increase, rule_of_55_override) VALUES (?, ?, ?, 60, 95, '0.05', '0.03', '0.03', ?)",
      ).run(s.id, s.profileId, s.personId, s.ruleOf55 ? 1 : 0);
    for (const r of PERSON_ROWS)
      db.prepare(
        "INSERT INTO retirement_profile_people (id, profile_id, person_id, retirement_age, end_age, rule_of_55_override) VALUES (?, ?, ?, 60, 95, ?)",
      ).run(
        r.id,
        r.profileId,
        r.personId,
        r.before === null ? null : r.before ? 1 : 0,
      );
    db.close();
    fs.writeFileSync(journalPath(), shipped);
  }

  /** Each case's per-person Rule of 55 setting, as stored. */
  const personRows = () => {
    const db = open();
    const got = PERSON_ROWS.map(
      (c) =>
        (
          db
            .prepare(
              "SELECT rule_of_55_override AS v FROM retirement_profile_people WHERE id = ?",
            )
            .get(c.id) as { v: number | null }
        ).v,
    );
    db.close();
    return got.map((v) => (v === null ? null : v === 1));
  };

  /** The settings table's dropped columns still there, and the people
   *  table's indexes on the spouse column. */
  const shape = () => {
    const db = open();
    const columns = (
      db.prepare("PRAGMA table_info(retirement_settings)").all() as {
        name: string;
      }[]
    )
      .map((c) => c.name)
      .filter((n) =>
        ["raises_during_retirement", "rule_of_55_override"].includes(n),
      );
    const spouseIndexes = (
      db.prepare("PRAGMA index_list(people)").all() as { name: string }[]
    )
      .map((i) => i.name)
      .filter((n) => n.includes("spouse"));
    db.close();
    return { columns, spouseIndexes };
  };
  const SHAPE_AFTER = {
    columns: [],
    spouseIndexes: ["people_spouse_person_id_idx"],
  };

  it("converts as a pending migration, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(personRows()).toEqual(AFTER);
    expect(shape()).toEqual(SHAPE_AFTER);
    runSQLite();
    expect(personRows()).toEqual(AFTER);
    expect(shape()).toEqual(SHAPE_AFTER);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])("a squash replay (%s) twice over keeps every setting", (_, damage) => {
    installBefore();
    runSQLite();
    for (let run = 0; run < 2; run++) {
      const db = open();
      db.exec(damage);
      db.close();
      runSQLite();
      expect(personRows()).toEqual(AFTER);
      expect(shape()).toEqual(SHAPE_AFTER);
    }
  });
});
