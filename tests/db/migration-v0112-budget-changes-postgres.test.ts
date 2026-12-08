/**
 * The budget changes tag through the real migrator on PostgreSQL
 * (db-migrate.ts's runPostgres, run as the image runs it): each year's
 * per-person budget change is copied onto every Retirement Profile and the
 * per-person rows stay; as a pending migration and in a squash replay, twice
 * over. Only when TEST_DATABASE_URL names a throwaway database (CI's
 * PostgreSQL job): it drops the database's schemas.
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
import { AFTER, OLD_ROWS, PEOPLE, PROFILES, TAG } from "./budget-changes-cases";
import { installSchemaBefore } from "./install-before";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const EXPECTED = { changes: AFTER, old: OLD_ROWS.length };

describe.skipIf(skipWithoutPostgres)(
  "the budget changes tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-budget-changes");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-changes-pg-"));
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
      for (const p of PEOPLE)
        await client.query(
          "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES ($1, $2, '1980-01-01', $3)",
          [p.id, p.name, p.is_primary_user],
        );
      for (const p of PROFILES)
        await client.query(
          "INSERT INTO retirement_profiles (id, name) VALUES ($1, $2)",
          [p.id, p.name],
        );
      for (const r of OLD_ROWS)
        await client.query(
          "INSERT INTO retirement_budget_overrides (id, person_id, projection_year, override_monthly_budget, notes) VALUES ($1, $2, $3, $4, $5)",
          [
            r.id,
            r.person_id,
            r.projection_year,
            r.override_monthly_budget,
            r.notes,
          ],
        );
    }

    /** The copied changes, and how many per-person rows are left. */
    const state = async () => {
      const { rows } = await client.query<{
        profileId: number;
        year: number;
        monthly: string;
        notes: string | null;
      }>(
        'SELECT profile_id AS "profileId", projection_year AS year, override_monthly_budget AS monthly, notes FROM retirement_budget_changes ORDER BY profile_id, projection_year',
      );
      const old = await client.query<{ n: string }>(
        "SELECT count(*) AS n FROM retirement_budget_overrides",
      );
      return {
        changes: rows.map((r) => ({ ...r, monthly: Number(r.monthly) })),
        old: Number(old.rows[0]!.n),
      };
    };

    it("converts as a pending migration, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await state()).toEqual(EXPECTED);
      migrate();
      expect(await state()).toEqual(EXPECTED);
    });

    it("a squash replay after every change was deleted copies nothing again", async () => {
      await installBefore();
      migrate();
      await client.query("DELETE FROM retirement_budget_changes");
      await client.query("DELETE FROM drizzle.__drizzle_migrations");
      migrate();
      expect(await state()).toEqual({ changes: [], old: OLD_ROWS.length });
    });

    it("a squash replay (a cleared journal) twice over copies nothing again", async () => {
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
