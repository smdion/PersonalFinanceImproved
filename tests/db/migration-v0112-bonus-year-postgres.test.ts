/**
 * The bonus-year tag through the real migrator on PostgreSQL (db-migrate.ts's runPostgres, run
 * as the image runs it): each set bonus stored as an amount alone gets the upgrade day's year
 * in the household's zone; as a pending migration and in a squash replay, twice over. Only when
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
import { JOB_IDS, PROFILES, TAG, ZONE_SETTING } from "./bonus-year-cases";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");

describe.skipIf(skipWithoutPostgres)(
  "the bonus-year tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-bonus-year");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(
        path.join(tmpdir(), "ledgr-migration-bonus-year-pg-"),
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

    const journalPath = () =>
      path.join(dir, "drizzle", "meta", "_journal.json");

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
     *  invented rows; the journal is then the shipped one. */
    async function installBefore() {
      await dropAllSchemas(client);
      const shipped = fs.readFileSync(
        path.join(REPO, "drizzle", "meta", "_journal.json"),
        "utf8",
      );
      const journal = JSON.parse(shipped) as { entries: { tag: string }[] };
      const at = journal.entries.findIndex((e) => e.tag === TAG);
      expect(at).toBeGreaterThan(0);
      journal.entries.splice(at);
      fs.writeFileSync(journalPath(), JSON.stringify(journal, null, 2));
      migrate();
      await client.query(
        "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES (1, 'Invented', '1980-01-01', true)",
      );
      for (const id of JOB_IDS)
        await client.query(
          "INSERT INTO jobs (id, person_id, employer_name, start_date, is_speculative) VALUES ($1, 1, $2, '2020-01-01', false)",
          [id, `Invented ${id}`],
        );
      for (const p of PROFILES)
        await client.query(
          "INSERT INTO salary_profiles (id, name, salaries) VALUES ($1, $2, $3::jsonb)",
          [p.id, p.name, JSON.stringify(p.before)],
        );
      await client.query(
        "INSERT INTO app_settings (key, value) VALUES ($1, $2::jsonb)",
        [ZONE_SETTING.key, JSON.stringify(ZONE_SETTING.value)],
      );
      fs.writeFileSync(journalPath(), shipped);
    }

    /** Each profile's entries, as stored. */
    const salaries = async () => {
      const { rows } = await client.query<{ id: number; s: unknown }>(
        "SELECT id, salaries AS s FROM salary_profiles",
      );
      return PROFILES.map((p) => rows.find((r) => r.id === p.id)?.s);
    };

    /** The rows after the tag: the migrator's year is the UTC year (the zone setting) on its run. */
    const after = (year: number) => PROFILES.map((p) => p.after(year));

    it("converts as a pending migration, and a later start writes nothing", async () => {
      await installBefore();
      const year = new Date().getUTCFullYear();
      migrate();
      expect(await salaries()).toEqual(after(year));
      migrate();
      expect(await salaries()).toEqual(after(year));
    });

    it("a squash replay (a cleared journal) twice over keeps every set bonus and year", async () => {
      await installBefore();
      const year = new Date().getUTCFullYear();
      migrate();
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await salaries()).toEqual(after(year));
      }
    });
  },
);
