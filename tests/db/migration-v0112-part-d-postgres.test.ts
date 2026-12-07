/**
 * The Part D tag through the real migrator on PostgreSQL (db-migrate.ts's
 * runPostgres, run as the image runs it): an install at the tag before it
 * gets the column with every saved person on Part D, as a pending migration
 * and in a squash replay, twice over; a person saved off Part D since stays
 * off through every replay; a row inserted without the column is on Part D.
 * Only when TEST_DATABASE_URL names a throwaway database (CI's PostgreSQL
 * job): it drops the database's schemas.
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
const TAG = "0032_v0112_part_d";
/** Three invented adults. */
const IDS = [91, 92, 93];

describe.skipIf(skipWithoutPostgres)(
  "the Part D tag through the real migrator (PostgreSQL)",
  // Each test spawns the real migrator, which can take as long as its spawn allows.
  { timeout: 180_000 },
  () => {
    let testDb: ReturnType<typeof pointAtTestDatabase>;
    let client: pg.Client;
    let dir: string;

    beforeAll(async () => {
      testDb = pointAtTestDatabase("migration-part-d");
      client = new pg.Client({ connectionString: testDb.url });
      await client.connect();
      dir = fs.mkdtempSync(path.join(tmpdir(), "ledgr-migration-part-d-pg-"));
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

    /** An empty database migrated to just before the tag, holding three
     *  people; the journal is then the shipped one. */
    async function installBefore() {
      await dropAllSchemas(client);
      installSchemaBefore(dir, TAG);
      for (const id of IDS)
        await client.query(
          "INSERT INTO people (id, name, date_of_birth, is_primary_user) VALUES ($1, $2, '1955-01-01', $3)",
          [id, `Invented ${id}`, id === IDS[0]],
        );
    }

    const enrolled = async () =>
      (
        await client.query<{ d: boolean }>(
          "SELECT medicare_part_d AS d FROM people ORDER BY id",
        )
      ).rows.map((r) => r.d);

    it("adds the column with every saved person on Part D, and a later start writes nothing", async () => {
      await installBefore();
      migrate();
      expect(await enrolled()).toEqual([true, true, true]);
      migrate();
      expect(await enrolled()).toEqual([true, true, true]);
    });

    it("a squash replay (a cleared journal) twice over keeps a person saved off Part D", async () => {
      await installBefore();
      migrate();
      await client.query(
        "UPDATE people SET medicare_part_d = false WHERE id = $1",
        [IDS[1]],
      );
      for (let run = 0; run < 2; run++) {
        await client.query("DELETE FROM drizzle.__drizzle_migrations");
        migrate();
        expect(await enrolled()).toEqual([true, false, true]);
      }
    });

    it("a person inserted without the column is on Part D", async () => {
      await installBefore();
      migrate();
      await client.query(
        "INSERT INTO people (id, name, date_of_birth) VALUES (94, 'Invented 94', '1990-01-01')",
      );
      expect(await enrolled()).toEqual([true, true, true, true]);
    });
  },
);
