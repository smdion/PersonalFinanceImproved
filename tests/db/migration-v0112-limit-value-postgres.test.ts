/**
 * The limit-value tag through the real migrator on PostgreSQL (db-migrate.ts's
 * runPostgres, run as the image runs it): `contribution_limits.value` widens
 * from numeric(12,6) to numeric(14,6), so a limit of $1,000,000 or more
 * stores (numeric(12,6) refuses it with "numeric field overflow"). Every
 * saved value keeps its exact text, as a pending migration and in a squash
 * replay, twice over. Only when TEST_DATABASE_URL names a throwaway database
 * (CI's PostgreSQL job): it drops the database's schemas.
 */
// First: its mocks must be in place before any app module loads.
import {
  dropAllSchemas,
  pointAtTestDatabase,
  skipWithoutPostgres,
} from "../routers/setup-postgres";
import { childFailure } from "../helpers/child-failure";
import { installSchemaBefore } from "./install-before";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { tmpdir } from "node:os";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const TAG = "0025_v0112_limit_value";
/** Invented limits in a year no tax-data file keys, so the reference
 *  reconcile leaves them alone: the most numeric(12,6) holds, a dollar
 *  limit and a rate. */
const SAVED: [string, string][] = [
  ["invented_edge", "999999.999999"],
  ["invented_limit", "23500.000000"],
  ["invented_rate", "0.370000"],
];
const MILLION = "1000000.000000";
/** The saved limits plus $1,000,000, in limit-type order. */
const WITH_MILLION: [string, string][] = [
  ...SAVED.slice(0, 2),
  ["invented_million", MILLION],
  ...SAVED.slice(2),
];

describe.skipIf(skipWithoutPostgres)(
  "the limit-value tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-limit-value");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(
        path.join(tmpdir(), "ledgr-migration-limit-value-pg-"),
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

    const insert = (limitType: string, value: string) =>
      client.query(
        "INSERT INTO contribution_limits (tax_year, limit_type, value) VALUES (1990, $1, $2)",
        [limitType, value],
      );

    /** An empty database migrated to just before the tag, holding the
     *  saved limits; the journal is then the shipped one. */
    async function installBefore() {
      await dropAllSchemas(client);
      installSchemaBefore(dir, TAG);
      for (const [limitType, value] of SAVED) await insert(limitType, value);
    }

    const saved = async () =>
      (
        await client.query<{ t: string; v: string }>(
          "SELECT limit_type AS t, value::text AS v FROM contribution_limits WHERE tax_year = 1990 ORDER BY limit_type",
        )
      ).rows.map((r) => [r.t, r.v]);

    const columnType = async () =>
      (
        await client.query<{ p: number; s: number }>(
          "SELECT numeric_precision AS p, numeric_scale AS s FROM information_schema.columns WHERE table_name = 'contribution_limits' AND column_name = 'value'",
        )
      ).rows;

    it("before the tag, $1,000,000 overflows the column", async () => {
      await installBefore();
      await expect(insert("invented_million", MILLION)).rejects.toMatchObject({
        code: "22003",
      });
    });

    it("widens the column to numeric(14,6), keeps every saved value, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await columnType()).toEqual([{ p: 14, s: 6 }]);
      expect(await saved()).toEqual(SAVED);
      await insert("invented_million", MILLION);
      migrate();
      expect(await columnType()).toEqual([{ p: 14, s: 6 }]);
      expect(await saved()).toEqual(WITH_MILLION);
    });

    it("an install before the tag holds no reference data, so a shipped $1,000,000 limit stores once the tag runs", async () => {
      const link = path.join(dir, "tax-data");
      const million = path.join(dir, "tax-data-million");
      fs.cpSync(path.join(REPO, "tax-data"), million, { recursive: true });
      const year = path.join(million, "us-federal", "2026.json");
      const file = JSON.parse(fs.readFileSync(year, "utf8")) as {
        limits: Record<string, { value: number }>;
      };
      file.limits["ss_wage_base"]!.value = 1_000_000;
      fs.writeFileSync(year, JSON.stringify(file, null, 2));
      fs.rmSync(link);
      fs.symlinkSync(million, link);
      try {
        await installBefore();
        migrate();
        const { rows } = await client.query<{ v: string }>(
          "SELECT value::text AS v FROM contribution_limits WHERE tax_year = 2026 AND limit_type = 'ss_wage_base'",
        );
        expect(rows).toEqual([{ v: MILLION }]);
      } finally {
        fs.rmSync(link);
        fs.symlinkSync(path.join(REPO, "tax-data"), link);
      }
    });

    it("a squash replay (a cleared journal) twice over keeps $1,000,000 and every saved value", async () => {
      await installBefore();
      migrate();
      await insert("invented_million", MILLION);
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await columnType()).toEqual([{ p: 14, s: 6 }]);
        expect(await saved()).toEqual(WITH_MILLION);
      }
    });
  },
);
