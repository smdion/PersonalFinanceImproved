/**
 * The year-adjustment-budget tag through the real migrator on PostgreSQL (db-migrate.ts's
 * runPostgres, run as the image runs it): each relocation year adjustment's profile and column
 * become one `budget` value; as a pending migration and in a squash replay, twice over. Only when
 * TEST_DATABASE_URL names a throwaway database (CI's PostgreSQL job): it drops the database's
 * schemas.
 */
// First: its mocks must be in place before any app module loads.
import {
  dropAllSchemas,
  pointAtTestDatabase,
  skipWithoutPostgres,
} from "../routers/setup-postgres";
import { childFailure } from "../helpers/child-failure";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";
import { SCENARIOS, TAG } from "./year-adjustment-budget-cases";
import { installSchemaBefore } from "./install-before";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const AFTER = SCENARIOS.map((s) => s.after);

describe.skipIf(skipWithoutPostgres)(
  "the year-adjustment-budget tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-year-adjustment-budget");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(
        path.join(tmpdir(), "ledgr-migration-year-adjustment-pg-"),
      );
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
      if (r.status !== 0) throw childFailure("db-migrate.ts", r);
    }

    /** An empty database migrated to just before the tag, holding the
     *  invented scenarios; the journal is then the shipped one. */
    async function installBefore() {
      await dropAllSchemas(client);
      installSchemaBefore(dir, TAG);
      for (const s of SCENARIOS)
        await client.query(
          "INSERT INTO relocation_scenarios (id, name, params) VALUES ($1, $2, $3::jsonb)",
          [s.id, s.name, JSON.stringify(s.before)],
        );
    }

    /** Each scenario's params, as stored. */
    const stored = async () => {
      const { rows } = await client.query<{ id: number; p: unknown }>(
        "SELECT id, params AS p FROM relocation_scenarios",
      );
      return SCENARIOS.map((s) => rows.find((r) => r.id === s.id)?.p);
    };

    it("converts as a pending migration, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await stored()).toEqual(AFTER);
      migrate();
      expect(await stored()).toEqual(AFTER);
    });

    it("a squash replay (a cleared journal) twice over keeps every adjustment as converted", async () => {
      await installBefore();
      migrate();
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await stored()).toEqual(AFTER);
      }
    });
  },
);
