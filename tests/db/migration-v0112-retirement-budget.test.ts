/**
 * The Retirement budget tag through the real SQLite migrator: an install at
 * the tag before it gets the three Retirement budget app settings on every
 * Retirement Profile, and the settings are deleted; as a pending migration
 * and in either squash replay, twice over, and a later start writes nothing.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import Database from "better-sqlite3";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { runSQLite } from "../../db-migrate";
import { installSqliteBefore } from "./install-before";
import {
  AFTER,
  BUDGET_PROFILES,
  OTHER_SETTING,
  PROFILES,
  SETTINGS,
  TAG,
} from "./retirement-budget-cases";

const REPO = process.cwd();
const FOLDER = "drizzle-sqlite";
const EXPECTED = {
  budgets: PROFILES.map(() => AFTER),
  keys: [OTHER_SETTING.key],
};

describe("the Retirement budget tag through the real migrator (SQLite)", () => {
  let dir: string;
  const env = { ...process.env };
  const open = () => new Database(process.env.SQLITE_PATH!);

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-budget-"));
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
    installSqliteBefore(dir, TAG);
    const db = open();
    db.prepare("DELETE FROM app_settings").run();
    for (const p of BUDGET_PROFILES)
      db.prepare(
        'INSERT INTO budget_profiles (id, name, column_labels) VALUES (?, ?, \'["Lean","Full"]\')',
      ).run(p.id, p.name);
    for (const p of PROFILES)
      db.prepare(
        "INSERT INTO retirement_profiles (id, name) VALUES (?, ?)",
      ).run(p.id, p.name);
    for (const s of [OTHER_SETTING, ...SETTINGS])
      db.prepare(
        "INSERT INTO app_settings (id, key, value) VALUES (?, ?, ?)",
      ).run(s.id, s.key, JSON.stringify(s.value));
    db.close();
  }

  /** Each profile's three columns, and the settings keys left. */
  const state = () => {
    const db = open();
    const rows = db
      .prepare(
        "SELECT retirement_budget_profile_id AS budgetProfileId, retirement_budget_column AS column, retirement_budget_amount AS amount FROM retirement_profiles ORDER BY id",
      )
      .all() as {
      budgetProfileId: number | null;
      column: number | null;
      amount: string | null;
    }[];
    const keys = (
      db
        .prepare(
          "SELECT key FROM app_settings WHERE key LIKE 'retirement_dec%' OR key = 'budget_active_column' ORDER BY id",
        )
        .all() as {
        key: string;
      }[]
    ).map((r) => r.key);
    db.close();
    return {
      budgets: rows.map((r) => ({
        ...r,
        amount: r.amount == null ? null : Number(r.amount),
      })),
      keys,
    };
  };

  it("converts as a pending migration, and a later start writes nothing", () => {
    installBefore();
    runSQLite();
    expect(state()).toEqual(EXPECTED);
    runSQLite();
    expect(state()).toEqual(EXPECTED);
  });

  it.each([
    [
      "a recorded hash that no longer matches",
      "UPDATE __drizzle_migrations SET hash = 'not-a-hash' WHERE id = (SELECT max(id) FROM __drizzle_migrations)",
    ],
    ["a cleared journal", "DELETE FROM __drizzle_migrations"],
  ])(
    "a squash replay (%s) twice over keeps the Retirement budget",
    (_, damage) => {
      installBefore();
      runSQLite();
      for (let run = 0; run < 2; run++) {
        const db = open();
        db.exec(damage);
        db.close();
        runSQLite();
        expect(state()).toEqual(EXPECTED);
      }
    },
  );
});
