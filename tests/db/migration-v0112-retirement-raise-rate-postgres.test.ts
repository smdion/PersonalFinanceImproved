/**
 * The retirement raise-rate tag through the real migrator on PostgreSQL
 * (db-migrate.ts's runPostgres, run as the image runs it): each person in a
 * profile with a settings row gets a per-person row, each per-person row's
 * raise rate is what the engine read (an added row also takes the household
 * row's Rule of 55 setting), and the settings table loses
 * salary_annual_increase and rule_of_55_override; as a pending migration and
 * in a squash replay, twice over. Only when TEST_DATABASE_URL names a throwaway database (CI's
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
import {
  ADDED,
  PEOPLE,
  PERSON_ROWS,
  PROFILES,
  SETTINGS,
  TAG,
} from "./retirement-raise-rate-cases";

const REPO = process.cwd();
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");
const num = (v: unknown) => (v == null ? null : Number(v));
const AFTER = {
  rates: PERSON_ROWS.map((c) => num(c.after)),
  added: ADDED.map((r) => ({ ...r, rate: num(r.rate) })),
  columns: [],
};

describe.skipIf(skipWithoutPostgres)(
  "the retirement raise-rate tag through the real migrator (PostgreSQL)",
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-raise-rate");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(
        path.join(tmpdir(), "ledgr-migration-raise-rate-pg-"),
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
          "INSERT INTO retirement_settings (id, profile_id, person_id, retirement_age, end_age, return_after_retirement, annual_inflation, salary_annual_increase, rule_of_55_override) VALUES ($1, $2, $3, $4, $5, '0.05', '0.03', $6, $7)",
          [s.id, s.profileId, s.personId, s.age, s.end, s.rate, s.rule55],
        );
      for (const r of PERSON_ROWS)
        await client.query(
          "INSERT INTO retirement_profile_people (id, profile_id, person_id, retirement_age, end_age, salary_annual_increase) VALUES ($1, $2, $3, 60, 95, $4)",
          [r.id, r.profileId, r.personId, r.before],
        );
      fs.writeFileSync(journalPath(), shipped);
    }

    /** Each case's raise rate, the added rows, and the settings column. */
    const state = async () => {
      const { rows } = await client.query<{
        id: number;
        profileId: number;
        personId: number;
        age: number;
        end: number;
        rate: string | null;
        rule55: boolean | null;
      }>(
        'SELECT id, profile_id AS "profileId", person_id AS "personId", retirement_age AS age, end_age AS "end", salary_annual_increase AS rate, rule_of_55_override AS rule55 FROM retirement_profile_people ORDER BY profile_id, person_id',
      );
      const columns = (
        await client.query<{ c: string }>(
          "SELECT column_name AS c FROM information_schema.columns WHERE table_name = 'retirement_settings' AND column_name IN ('salary_annual_increase', 'rule_of_55_override')",
        )
      ).rows.map((r) => r.c);
      return {
        rates: PERSON_ROWS.map((c) =>
          num(rows.find((r) => r.id === c.id)?.rate),
        ),
        added: rows
          .filter((r) => !PERSON_ROWS.some((c) => c.id === r.id))
          .map(({ id: _id, ...r }) => ({ ...r, rate: num(r.rate) })),
        columns,
      };
    };

    it("converts as a pending migration, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await state()).toEqual(AFTER);
      migrate();
      expect(await state()).toEqual(AFTER);
    });

    it("a squash replay (a cleared journal) twice over keeps every rate", async () => {
      await installBefore();
      migrate();
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await state()).toEqual(AFTER);
      }
    });
  },
);
