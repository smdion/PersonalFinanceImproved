/**
 * The first-retirement-profile tag through the real migrator on PostgreSQL
 * (db-migrate.ts's runPostgres, run as the image runs it): an install with
 * settings rows and no Retirement profile gets "Current Retirement",
 * active, holding each person's settings row and a per-person row made
 * from it; as a pending migration and in a squash replay, twice over; from
 * before the one-source tag too, Rule of 55 "off" kept. An install that
 * has a profile is left as it is. Only when TEST_DATABASE_URL
 * names a throwaway database (CI's PostgreSQL job): it drops the
 * database's schemas.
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
const TSX = path.join(REPO, "node_modules", ".bin", "tsx");

describe.skipIf(skipWithoutPostgres)(
  "the first-retirement-profile tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-first-profile");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(
        path.join(tmpdir(), "ledgr-migration-first-profile-pg-"),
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

    /** An empty database migrated to just before `tag`, holding the
     *  invented rows (and `profile`, when given); the journal is then the
     *  shipped one. */
    async function installBefore(
      profile?: { id: number; name: string },
      tag = TAG,
    ) {
      await dropAllSchemas(client);
      const shipped = fs.readFileSync(
        path.join(REPO, "drizzle", "meta", "_journal.json"),
        "utf8",
      );
      const journal = JSON.parse(shipped) as { entries: { tag: string }[] };
      const at = journal.entries.findIndex((e) => e.tag === tag);
      expect(at).toBeGreaterThan(0);
      journal.entries.splice(at);
      fs.writeFileSync(journalPath(), JSON.stringify(journal, null, 2));
      migrate();
      for (const p of PEOPLE)
        await client.query(
          "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES ($1, $2, '1980-01-01', $3)",
          [p.id, p.name, p.primary],
        );
      if (profile)
        await client.query(
          "INSERT INTO retirement_profiles (id, name) VALUES ($1, $2)",
          [profile.id, profile.name],
        );
      for (const s of SETTINGS)
        await client.query(
          "INSERT INTO retirement_settings (id, profile_id, person_id, retirement_age, end_age, return_after_retirement, annual_inflation, salary_annual_increase, social_security_monthly, ss_start_age, rule_of_55_override) VALUES ($1, NULL, $2, $3, $4, '0.05', '0.03', $5, $6, $7, $8)",
          [
            s.id,
            s.personId,
            s.retirementAge,
            s.endAge,
            s.raiseRate,
            s.socialSecurityMonthly,
            s.ssStartAge,
            s.ruleOf55,
          ],
        );
      fs.writeFileSync(journalPath(), shipped);
    }

    /** The profiles, the active setting, the settings rows' profile and
     *  the first profile's per-person rows, as stored. */
    const adoption = async (): Promise<Adoption> => {
      const profiles = (
        await client.query<{ id: number; name: string }>(
          "SELECT id, name FROM retirement_profiles ORDER BY id",
        )
      ).rows;
      const active = (
        await client.query<{ value: unknown }>(
          "SELECT value FROM app_settings WHERE key = 'active_retirement_profile_id'",
        )
      ).rows[0];
      const settings = (
        await client.query<{ id: number; profile_id: number | null }>(
          "SELECT id, profile_id FROM retirement_settings ORDER BY id",
        )
      ).rows;
      const personRows = (
        await client.query<Record<string, unknown>>(
          "SELECT person_id, retirement_age, end_age, social_security_monthly, ss_start_age, salary_annual_increase, rule_of_55_override FROM retirement_profile_people WHERE profile_id = $1 ORDER BY person_id",
          [profiles[0]?.id ?? -1],
        )
      ).rows;
      return {
        profiles: profiles.map((p) => p.name),
        activeIsFirst: active !== undefined && active.value === profiles[0]?.id,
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
              : r["rule_of_55_override"] === true,
        })),
      };
    };

    it("adopts as a pending migration, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await adoption()).toEqual(ADOPTION);
      migrate();
      expect(await adoption()).toEqual(ADOPTION);
    });

    it("an upgrade from before the one-source tag keeps each Rule of 55 read", async () => {
      await installBefore(undefined, ONE_SOURCE_TAG);
      migrate();
      expect(await adoption()).toEqual(ADOPTION);
    });

    it("a squash replay (a cleared journal) twice over keeps the one profile", async () => {
      await installBefore();
      migrate();
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await adoption()).toEqual(ADOPTION);
      }
    });

    it("leaves an install that has a profile as it is", async () => {
      await installBefore(HELD_PROFILE);
      migrate();
      expect(await adoption()).toEqual({
        profiles: [HELD_PROFILE.name],
        activeIsFirst: false,
        settings: SETTINGS.map((s) => ({ id: s.id, inProfile: false })),
        personRows: [],
      });
    });
  },
);
