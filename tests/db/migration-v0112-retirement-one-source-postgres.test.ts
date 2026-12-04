/**
 * The retirement one-source tag through the real migrator on PostgreSQL
 * (db-migrate.ts's runPostgres, run as the image runs it): each empty
 * per-person Rule of 55 setting takes its profile's household settings
 * row's value, the settings table loses raises_during_retirement and
 * rule_of_55_override, and people.spouse_person_id gets its index; as a
 * pending migration and in a squash replay, twice over. Only when
 * TEST_DATABASE_URL names a throwaway database (CI's PostgreSQL job): it
 * drops the database's schemas.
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
  PEOPLE,
  PERSON_ROWS,
  PROFILES,
  SETTINGS,
  TAG,
} from "./retirement-one-source-cases";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const AFTER = PERSON_ROWS.map((c) => c.after);
const SHAPE_AFTER = {
  columns: [],
  spouseIndexes: ["people_spouse_person_id_idx"],
};

describe.skipIf(skipWithoutPostgres)(
  "the retirement one-source tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-one-source");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(
        path.join(tmpdir(), "ledgr-migration-one-source-pg-"),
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
      if (r.status !== 0)
        throw new Error(
          `db-migrate.ts exited ${r.status}:\n${r.stderr}\n${r.stdout}`,
        );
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
      for (const p of PEOPLE)
        await client.query(
          "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES ($1, $2, '1980-01-01', $3)",
          [p.id, p.name, p.primary],
        );
      for (const p of PROFILES)
        await client.query(
          "INSERT INTO retirement_profiles (id, name) VALUES ($1, $2)",
          [p.id, p.name],
        );
      for (const s of SETTINGS)
        await client.query(
          "INSERT INTO retirement_settings (id, profile_id, person_id, retirement_age, end_age, return_after_retirement, annual_inflation, salary_annual_increase, rule_of_55_override) VALUES ($1, $2, $3, 60, 95, '0.05', '0.03', '0.03', $4)",
          [s.id, s.profileId, s.personId, s.ruleOf55],
        );
      for (const r of PERSON_ROWS)
        await client.query(
          "INSERT INTO retirement_profile_people (id, profile_id, person_id, retirement_age, end_age, rule_of_55_override) VALUES ($1, $2, $3, 60, 95, $4)",
          [r.id, r.profileId, r.personId, r.before],
        );
      fs.writeFileSync(journalPath(), shipped);
    }

    /** Each case's per-person Rule of 55 setting, as stored. */
    const personRows = async () => {
      const { rows } = await client.query<{ id: number; v: boolean | null }>(
        "SELECT id, rule_of_55_override AS v FROM retirement_profile_people",
      );
      return PERSON_ROWS.map((c) => rows.find((r) => r.id === c.id)?.v);
    };

    /** The settings table's dropped columns still there, and the people
     *  table's indexes on the spouse column. */
    const shape = async () => ({
      columns: (
        await client.query<{ c: string }>(
          "SELECT column_name AS c FROM information_schema.columns WHERE table_name = 'retirement_settings' AND column_name IN ('raises_during_retirement', 'rule_of_55_override')",
        )
      ).rows.map((r) => r.c),
      spouseIndexes: (
        await client.query<{ i: string }>(
          "SELECT indexname AS i FROM pg_indexes WHERE tablename = 'people' AND indexdef LIKE '%spouse_person_id%'",
        )
      ).rows.map((r) => r.i),
    });

    it("converts as a pending migration, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await personRows()).toEqual(AFTER);
      expect(await shape()).toEqual(SHAPE_AFTER);
      migrate();
      expect(await personRows()).toEqual(AFTER);
      expect(await shape()).toEqual(SHAPE_AFTER);
    });

    it("a squash replay (a cleared journal) twice over keeps every setting", async () => {
      await installBefore();
      migrate();
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await personRows()).toEqual(AFTER);
        expect(await shape()).toEqual(SHAPE_AFTER);
      }
    });
  },
);
