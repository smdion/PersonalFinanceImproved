/**
 * The Retirement budget tag through the real migrator on PostgreSQL
 * (db-migrate.ts's runPostgres, run as the image runs it): the three
 * Retirement budget app settings go onto every Retirement Profile and are
 * deleted; as a pending migration and in a squash replay, twice over. Only
 * when TEST_DATABASE_URL names a throwaway database (CI's PostgreSQL job):
 * it drops the database's schemas.
 */
// First: its mocks must be in place before any app module loads.
import {
  dropAllSchemas,
  pointAtTestDatabase,
  skipWithoutPostgres,
} from "../routers/setup-postgres";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import {
  AFTER,
  BUDGET_PROFILES,
  OTHER_SETTING,
  PROFILES,
  SETTINGS,
  TAG,
} from "./retirement-budget-cases";
import { installSchemaBefore } from "./install-before";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const EXPECTED = {
  budgets: PROFILES.map(() => AFTER),
  keys: [OTHER_SETTING.key],
};

describe.skipIf(skipWithoutPostgres)(
  "the Retirement budget tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-retirement-budget");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-budget-pg-"));
      fs.cpSync(path.join(REPO, "drizzle"), path.join(dir, "drizzle"), {
        recursive: true,
      });
      for (const data of ["tax-data", "reference-data"])
        fs.symlinkSync(path.join(REPO, data), path.join(dir, data));
    });
    afterAll(async () => {
      if (client) await dropAllSchemas(client);
      await client?.end();
      testDb?.restore();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });

    /** `tsx db-migrate.ts` in the scratch folder: runPostgres for real. */
    function migrate(): void {
      const env: NodeJS.ProcessEnv = { ...process.env };
      for (const key of Object.keys(env))
        if (key.startsWith("VITEST")) delete env[key];
      const r = spawnSync(TSX, [path.join(REPO, "db-migrate.ts")], {
        cwd: dir,
        env,
        encoding: "utf8",
        timeout: 180_000,
      });
      if (r.status !== 0)
        throw new Error(
          `db-migrate.ts exited ${r.status}:\n${r.stderr}\n${r.stdout}`,
        );
    }

    /** An empty database migrated to just before the tag, holding the
     *  invented rows; the journal is then the shipped one. */
    async function installBefore() {
      await dropAllSchemas(client);
      installSchemaBefore(dir, TAG);
      await client.query("DELETE FROM app_settings");
      for (const p of BUDGET_PROFILES)
        await client.query(
          `INSERT INTO budget_profiles (id, name, column_labels) VALUES ($1, $2, '["Lean","Full"]')`,
          [p.id, p.name],
        );
      for (const p of PROFILES)
        await client.query(
          "INSERT INTO retirement_profiles (id, name) VALUES ($1, $2)",
          [p.id, p.name],
        );
      for (const s of [OTHER_SETTING, ...SETTINGS])
        await client.query(
          "INSERT INTO app_settings (id, key, value) VALUES ($1, $2, $3::jsonb)",
          [s.id, s.key, JSON.stringify(s.value)],
        );
    }

    /** Each profile's three columns, and the settings keys left. */
    const state = async () => {
      const { rows } = await client.query<{
        budgetProfileId: number | null;
        column: number | null;
        amount: string | null;
      }>(
        'SELECT retirement_budget_profile_id AS "budgetProfileId", retirement_budget_column AS "column", retirement_budget_amount AS amount FROM retirement_profiles ORDER BY id',
      );
      const keys = (
        await client.query<{ key: string }>(
          "SELECT key FROM app_settings WHERE key LIKE 'retirement_dec%' OR key = 'budget_active_column' ORDER BY id",
        )
      ).rows.map((r) => r.key);
      return {
        budgets: rows.map((r) => ({
          ...r,
          amount: r.amount == null ? null : Number(r.amount),
        })),
        keys,
      };
    };

    it("converts as a pending migration, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await state()).toEqual(EXPECTED);
      migrate();
      expect(await state()).toEqual(EXPECTED);
    });

    it("a squash replay (a cleared journal) twice over keeps the Retirement budget", async () => {
      await installBefore();
      migrate();
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await state()).toEqual(EXPECTED);
      }
    });
  },
);
