/**
 * The first-retirement-profile tag through the real SQLite migrator: an
 * install at the tag before it, with settings rows and no Retirement
 * profile, gets "Current Retirement", active, holding each person's
 * settings row and a per-person row made from it; as a pending migration
 * and in either squash replay, twice over, and a later start writes
 * nothing; from before the one-source tag too, Rule of 55 "off" kept; and
 * through scripts/test-migration.sh. An install that has a profile is left
 * as it is.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";
import { childFailure } from "../helpers/child-failure";
import {
  ADOPTION,
  HELD_PROFILE,
  PEOPLE,
  SETTINGS,
  TAG,
  type Adoption,
} from "./first-retirement-profile-cases";
import { TAG as ONE_SOURCE_TAG } from "./retirement-one-source-cases";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";

describe("the first-retirement-profile tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const journalPath = () => path.join(dir, FOLDER, "meta", "_journal.json");
  const open = () => new Database(process.env.SQLITE_PATH!);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-first-profile-"));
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

  /** An install migrated to just before `tag`, holding the invented rows
   *  (and `profile`, when given); the journal is then the shipped one, so
   *  the tag is pending. */
  function installBefore(profile?: { id: number; name: string }, tag = TAG) {
    const shipped = fs.readFileSync(journalPath(), "utf8");
    const journal = JSON.parse(shipped) as { entries: { tag: string }[] };
    const at = journal.entries.findIndex((e) => e.tag === tag);
    expect(at).toBeGreaterThan(0);
    journal.entries.splice(at);
    fs.writeFileSync(journalPath(), JSON.stringify(journal, null, 2));
    runSQLite();
    const db = open();
    for (const p of PEOPLE)
      db.prepare(
        "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES (?, ?, '1980-01-01', ?)",
      ).run(p.id, p.name, p.primary ? 1 : 0);
    if (profile)
      db.prepare(
        "INSERT INTO retirement_profiles (id, name) VALUES (?, ?)",
      ).run(profile.id, profile.name);
    for (const s of SETTINGS)
      db.prepare(
        "INSERT INTO retirement_settings (id, profile_id, person_id, retirement_age, end_age, return_after_retirement, annual_inflation, salary_annual_increase, social_security_monthly, ss_start_age, rule_of_55_override) VALUES (?, NULL, ?, ?, ?, '0.05', '0.03', ?, ?, ?, ?)",
      ).run(
        s.id,
        s.personId,
        s.retirementAge,
        s.endAge,
        s.raiseRate,
        s.socialSecurityMonthly,
        s.ssStartAge,
        s.ruleOf55 ? 1 : 0,
      );
    db.close();
    fs.writeFileSync(journalPath(), shipped);
  }

  /** The profiles, the active setting, the settings rows' profile and the
   *  first profile's per-person rows, as stored. */
  const adoption = (): Adoption => {
    const db = open();
    const profiles = db
      .prepare("SELECT id, name FROM retirement_profiles ORDER BY id")
      .all() as { id: number; name: string }[];
    const active = db
      .prepare(
        "SELECT value FROM app_settings WHERE key = 'active_retirement_profile_id'",
      )
      .get() as { value: string } | undefined;
    const settings = db
      .prepare("SELECT id, profile_id FROM retirement_settings ORDER BY id")
      .all() as { id: number; profile_id: number | null }[];
    const personRows = db
      .prepare(
        "SELECT person_id, retirement_age, end_age, social_security_monthly, ss_start_age, salary_annual_increase, rule_of_55_override FROM retirement_profile_people WHERE profile_id = ? ORDER BY person_id",
      )
      .all(profiles[0]?.id ?? -1) as Record<string, unknown>[];
    db.close();
    return {
      profiles: profiles.map((p) => p.name),
      // The setting's JSON text: an id is its digits.
      activeIsFirst: active?.value === String(profiles[0]?.id),
      settings: settings.map((s) => ({
        id: s.id,
        inProfile: s.profile_id !== null && s.profile_id === profiles[0]?.id,
      })),
      personRows: personRows.map((r) => ({
        personId: Number(r["person_id"]),
        retirementAge: Number(r["retirement_age"]),
        endAge: Number(r["end_age"]),
        socialSecurityMonthly: Number(r["social_security_monthly"]),
        ssStartAge: Number(r["ss_start_age"]),
        raiseRate: Number(r["salary_annual_increase"]),
        ruleOf55:
          r["rule_of_55_override"] === null
            ? null
            : r["rule_of_55_override"] === 1,
      })),
    };
  };

  it("adopts as a pending migration, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(adoption()).toEqual(ADOPTION);
    runSQLite();
    expect(adoption()).toEqual(ADOPTION);
  });

  it("an upgrade from before the one-source tag keeps each Rule of 55 read", () => {
    installBefore(undefined, ONE_SOURCE_TAG);
    runSQLite();
    expect(adoption()).toEqual(ADOPTION);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])("a squash replay (%s) twice over keeps the one profile", (_, damage) => {
    installBefore();
    runSQLite();
    for (let run = 0; run < 2; run++) {
      const db = open();
      db.exec(damage);
      db.close();
      runSQLite();
      expect(adoption()).toEqual(ADOPTION);
    }
  });

  it(
    "passes the release gate's migration test, whose row-count check allows the tables the tag declares",
    { timeout: 180_000 },
    () => {
      installBefore();
      const env: NodeJS.ProcessEnv = { ...process.env };
      for (const key of Object.keys(env))
        if (key.startsWith("VITEST")) delete env[key];
      delete env.SQLITE_PATH;
      delete env.DATABASE_URL;
      env.ENCRYPTION_KEY = randomBytes(32).toString("base64");
      const r = spawnSync(
        "bash",
        [
          path.join(REPO, "scripts", "test-migration.sh"),
          path.join(dir, "ledgr.db"),
        ],
        { cwd: REPO, env, encoding: "utf8", timeout: 180_000 },
      );
      if (r.status !== 0) throw childFailure("test-migration.sh", r);
      for (const table of [
        "app_settings",
        "retirement_profile_people",
        "retirement_profiles",
      ])
        expect(r.stdout).toContain(
          `${table} (grows, allowed by a pending tag)`,
        );
      expect(r.stdout).toContain("MIGRATION TEST PASSED");
    },
  );

  it("leaves an install that has a profile as it is", () => {
    installBefore(HELD_PROFILE);
    runSQLite();
    expect(adoption()).toEqual({
      profiles: [HELD_PROFILE.name],
      activeIsFirst: false,
      settings: SETTINGS.map((s) => ({ id: s.id, inProfile: false })),
      personRows: [],
    });
  });
});
