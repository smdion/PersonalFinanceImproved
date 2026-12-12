/**
 * Read-merge-writes hold their row's lock on PostgreSQL: overlapping saves
 * to one Salary Profile or one budget profile each land, none lost, a
 * transaction waiting on a held row lock reads the holder's committed write,
 * a job delete racing a Salary Profile write leaves no entry for it, mapping
 * adds and mapped-asset deletes on one service each land, a non-admin's
 * restore or import keeps a connection edit it waited on, a spouse link
 * racing a primary-person save doesn't deadlock, and a finalized year's edit
 * carried into a later year waits on that year's rebuild.
 *
 * Runs only when TEST_DATABASE_URL names a throwaway database (its name
 * must end in `_test`): the test drops and rebuilds its schemas. CI runs it
 * in the PostgreSQL job.
 */
// First: its mocks must be in place before any app module loads.
import {
  closeAppPool,
  dropAllSchemas,
  pointAtTestDatabase,
  skipWithoutPostgres,
} from "./setup-postgres";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import type { Session } from "next-auth";
import { eq } from "drizzle-orm";
import type { AppRouter } from "@/server/routers";
import { BLANK_SALARY_ENTRY } from "@/lib/db/shapes/salary-entry-defaults";
import { runMigrator } from "./fresh-install-cases";

const adminSession: Session = {
  user: {
    id: "test-admin",
    name: "Test Admin",
    email: "admin@test.local",
    role: "admin",
    permissions: [],
  },
  expires: "2099-12-31T23:59:59.999Z",
};

const OVERLAPPING = 8;

describe.skipIf(skipWithoutPostgres)("row locks (PostgreSQL)", () => {
  let restoreEnv: () => void = () => {};
  let admin: pg.Client;
  let app: {
    db: typeof import("@/lib/db").db;
    schema: typeof import("@/lib/db/schema");
    lockedRow: typeof import("@/server/data/lock-row").lockedRow;
    caller: ReturnType<AppRouter["createCaller"]>;
  };
  const one = async (sql: string, params: unknown[] = []) =>
    (await admin.query<Record<string, unknown>>(sql, params)).rows[0]!;

  beforeAll(async () => {
    const testDatabase = pointAtTestDatabase("row-locks-pg");
    restoreEnv = testDatabase.restore;
    delete process.env.DEMO_ONLY;
    admin = new pg.Client({ connectionString: testDatabase.url });
    await admin.connect();
    await dropAllSchemas(admin);
    runMigrator();
    // Imported only after DATABASE_URL points at the test database: the db
    // module picks its dialect when it's first imported.
    const { appRouter } = await import("@/server/routers");
    const { createCallerFactory } = await import("@/server/trpc");
    const { db } = await import("@/lib/db");
    app = {
      db,
      schema: await import("@/lib/db/schema"),
      lockedRow: (await import("@/server/data/lock-row")).lockedRow,
      caller: createCallerFactory(appRouter)({
        db,
        session: adminSession,
        demoSchema: null,
      }),
    };
  });
  afterAll(async () => {
    await closeAppPool();
    if (admin) {
      await dropAllSchemas(admin);
      await admin.end();
    }
    restoreEnv();
  });

  it("a transaction waiting on a held row lock reads the holder's committed write", async () => {
    const { db, schema, lockedRow } = app;
    const { id } = await one(
      "INSERT INTO salary_profiles (name, salaries) VALUES ('Invented locks', '{}'::jsonb) RETURNING id",
    );
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const holding = new Promise<void>((r) => (locked = r));
    const first = db.transaction(async (tx) => {
      await lockedRow(tx, schema.salaryProfiles, Number(id));
      locked();
      await held;
      await tx
        .update(schema.salaryProfiles)
        .set({ salaries: { held: true } as never })
        .where(eq(schema.salaryProfiles.id, Number(id)));
    });
    await holding;
    const second = db.transaction(
      async (tx) =>
        (await lockedRow(tx, schema.salaryProfiles, Number(id)))?.salaries,
    );
    setTimeout(release, 50);
    await first;
    expect(await second).toEqual({ held: true });
  });

  it.each([
    ["a new profile", false],
    ["an existing profile it holds locked", true],
  ])(
    "a job delete racing a Salary Profile write (%s) neither deadlocks nor leaves an entry for the gone job",
    async (_, existing) => {
      const { db, schema, lockedRow } = app;
      const { refuseEntriesWithoutJobs } =
        await import("@/server/services/profiles/salary-entry-writes");
      const { deleteJobsAndEntries } =
        await import("@/server/data/delete-jobs");
      const { id: personId } = await one(
        "INSERT INTO people (name, date_of_birth) VALUES ('Invented Racer', '1980-01-01') RETURNING id",
      );
      const { id: jobId } = await one(
        "INSERT INTO jobs (person_id, employer_name, start_date) VALUES ($1, 'Invented Co', '2020-01-01') RETURNING id",
        [personId],
      );
      const key = String(jobId);
      const name = `Invented raced ${String(existing)}`;
      const { id: profileId } = await one(
        "INSERT INTO salary_profiles (name, salaries) VALUES ($1, '{}'::jsonb) RETURNING id",
        [existing ? name : `${name} (other)`],
      );
      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const locking = new Promise<void>((r) => (locked = r));
      // The writers' order: the job's key-share lock, then the profile's lock.
      const writer = db.transaction(async (tx) => {
        await refuseEntriesWithoutJobs(tx, [key]);
        if (existing)
          await lockedRow(tx, schema.salaryProfiles, Number(profileId));
        locked();
        await held;
        const salaries = { [key]: BLANK_SALARY_ENTRY } as never;
        if (existing)
          await tx
            .update(schema.salaryProfiles)
            .set({ salaries })
            .where(eq(schema.salaryProfiles.id, Number(profileId)));
        else await tx.insert(schema.salaryProfiles).values({ name, salaries });
      });
      await locking;
      const deleting = deleteJobsAndEntries(db, [Number(jobId)]);
      setTimeout(release, 50);
      await Promise.all([writer, deleting]);
      const after = await one(
        "SELECT salaries FROM salary_profiles WHERE name = $1",
        [name],
      );
      expect(after["salaries"]).toEqual({});
    },
  );

  it("overlapping entry removals on one Salary Profile each land", async () => {
    const salaries = Object.fromEntries(
      Array.from({ length: OVERLAPPING }, (_, i) => [
        String(1000 + i),
        BLANK_SALARY_ENTRY,
      ]),
    );
    const { id } = await one(
      "INSERT INTO salary_profiles (name, salaries) VALUES ('Invented overlap', $1::jsonb) RETURNING id",
      [JSON.stringify(salaries)],
    );
    await Promise.all(
      Object.keys(salaries).map((jobId) =>
        app.caller.salaryProfile.removeEntry({
          id: Number(id),
          jobId: Number(jobId),
        }),
      ),
    );
    const after = await one(
      "SELECT salaries FROM salary_profiles WHERE id = $1",
      [id],
    );
    expect(after["salaries"]).toEqual({});
  });

  it("overlapping column adds on one budget profile each land on the profile and every item", async () => {
    const profile = await app.caller.budget.createProfile({
      name: "Invented columns",
    });
    await Promise.all(
      Array.from({ length: OVERLAPPING }, (_, i) =>
        app.caller.budget.addColumn({
          label: `Column ${i}`,
          profileId: profile.id,
        }),
      ),
    );
    const labels = await one(
      "SELECT column_labels FROM budget_profiles WHERE id = $1",
      [profile.id],
    );
    expect(labels["column_labels"]).toHaveLength(OVERLAPPING + 1);
    const lengths = await admin.query<{ n: number }>(
      "SELECT DISTINCT jsonb_array_length(amounts) AS n FROM budget_items WHERE profile_id = $1",
      [profile.id],
    );
    expect(lengths.rows).toEqual([{ n: OVERLAPPING + 1 }]);
  });

  it("overlapping mapping adds and mapped-asset deletes on one service each land", async () => {
    const doomed = await Promise.all(
      Array.from({ length: OVERLAPPING }, async (_, i) =>
        Number(
          (
            await one(
              "INSERT INTO other_asset_items (name, year, value) VALUES ($1, 2024, '1') RETURNING id",
              [`Invented doomed ${i}`],
            )
          )["id"],
        ),
      ),
    );
    const mapped = doomed.map((id) => ({
      localId: `asset:${id}`,
      localName: `Invented doomed ${id}`,
      remoteAccountId: `remote-doomed-${id}`,
      syncDirection: "pull",
      assetId: id,
    }));
    await admin.query(
      "INSERT INTO api_connections (service, config, account_mappings) VALUES ('ynab', '{}', $1::jsonb)",
      [JSON.stringify(mapped)],
    );
    const added = Array.from(
      { length: OVERLAPPING },
      (_, i) => `Invented added ${i}`,
    );
    await Promise.all([
      ...added.map((assetName, i) =>
        app.caller.sync.createAssetAndMap({
          service: "ynab",
          assetName,
          balance: 100,
          remoteAccountId: `remote-added-${i}`,
          syncDirection: "pull",
        }),
      ),
      ...doomed.map((id) => app.caller.assets.deleteOtherAsset({ id })),
    ]);
    const after = await one(
      "SELECT account_mappings FROM api_connections WHERE service = 'ynab'",
    );
    expect(after["account_mappings"]).toHaveLength(OVERLAPPING);
    expect(after["account_mappings"]).toEqual(
      expect.arrayContaining(
        added.map((localName) => expect.objectContaining({ localName })),
      ),
    );
  });

  it.each([
    ["restore", true],
    ["import", false],
  ])(
    "a non-admin's %s waiting on a connection edit keeps the edit",
    async (_, restoring) => {
      const { createVersion, exportBackup, importBackup, restoreVersion } =
        await import("@/lib/db/backup/version-logic");
      const { db } = app;
      const config = (url: string) => JSON.stringify({ serverUrl: url });
      await admin.query("DELETE FROM api_connections");
      await admin.query(
        "INSERT INTO api_connections (service, config) VALUES ('actual', $1::jsonb)",
        [config("before")],
      );
      const version = await createVersion(db, {
        name: "before",
        type: "manual",
        createdBy: "test",
      });
      const backup = await exportBackup(db, { asAdmin: false });
      const notAdmin = { asAdmin: false, user: "Viewer" };

      await admin.query("BEGIN");
      await admin.query(
        "UPDATE api_connections SET config = $1::jsonb WHERE service = 'actual'",
        [config("edited")],
      );
      const writer = Number((await one("SELECT pg_backend_pid() AS pid")).pid);
      const replacing = restoring
        ? restoreVersion(db, version.id, notAdmin)
        : importBackup(db, backup, notAdmin);
      replacing.catch(() => {}); // awaited below; a failed wait mustn't leave it unhandled
      const watcher = new pg.Client({
        connectionString: process.env.DATABASE_URL,
      });
      await watcher.connect();
      try {
        // Commit only once the restore or import waits on the edit's lock.
        const deadline = Date.now() + 10_000;
        for (;;) {
          const waiting = await watcher.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> $1",
            [writer],
          );
          if (waiting.rowCount) break;
          if (Date.now() > deadline)
            throw new Error("the restore never waited on the edit");
          await new Promise((r) => setTimeout(r, 20));
        }
      } finally {
        await watcher.end();
        await admin.query("COMMIT");
      }
      await replacing;
      const after = await one(
        "SELECT config FROM api_connections WHERE service = 'actual'",
      );
      expect(after["config"]).toEqual({ serverUrl: "edited" });
    },
  );

  it("a spouse link racing a save that marks someone primary neither deadlocks nor loses either write", async () => {
    const { db, schema } = app;
    const { lockPeopleRows, clearOtherPrimaryPeople } =
      await import("@/server/data/people");
    await admin.query(
      "INSERT INTO people (name, date_of_birth) VALUES ('Invented Ann', '1970-01-01'), ('Invented Ben', '1972-01-01')",
    );
    // The link's update reaches rows in their stored order: the earlier row is the old primary.
    const [earlier, later] = (
      await admin.query<{ id: number }>(
        "SELECT id FROM people WHERE name IN ('Invented Ann', 'Invented Ben') ORDER BY ctid",
      )
    ).rows.map((r) => Number(r.id));
    await admin.query(
      "UPDATE people SET is_primary_user = (id = $1), spouse_person_id = NULL",
      [earlier],
    );
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let marked!: () => void;
    const marking = new Promise<void>((r) => (marked = r));
    // people.update's order: its lock, the person's own row, then the others marked primary.
    const saving = db.transaction(async (tx) => {
      await lockPeopleRows(tx);
      await tx
        .update(schema.people)
        .set({ isPrimaryUser: true })
        .where(eq(schema.people.id, later!));
      marked();
      await held;
      await clearOtherPrimaryPeople(tx, later!);
    });
    await marking;
    const linking = app.caller.people.setSpouse({
      id: earlier!,
      spousePersonId: later!,
    });
    linking.catch(() => {}); // awaited below; a failed wait mustn't leave it unhandled
    try {
      // Let the save go on only once the link waits on a lock (the save waits on nothing).
      const deadline = Date.now() + 10_000;
      for (;;) {
        const waiting = await admin.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'",
        );
        if (waiting.rowCount) break;
        if (Date.now() > deadline)
          throw new Error("the link never waited on the save");
        await new Promise((r) => setTimeout(r, 20));
      }
    } finally {
      release();
    }
    await Promise.all([saving, linking]);
    const rows = (
      await admin.query<{
        id: number;
        is_primary_user: boolean;
        spouse_person_id: number | null;
      }>(
        "SELECT id, is_primary_user, spouse_person_id FROM people WHERE id IN ($1, $2) ORDER BY id",
        [earlier, later],
      )
    ).rows;
    expect(
      Object.fromEntries(
        rows.map((r) => [
          Number(r.id),
          [r.is_primary_user, Number(r.spouse_person_id)],
        ]),
      ),
    ).toEqual({ [earlier!]: [false, later], [later!]: [true, earlier] });
  });

  it("a finalized year's edit carried into a later year waits on that year's rebuild, and neither change is lost", async () => {
    const { db, schema } = app;
    const { captureYearRollups, syncYearRollups } =
      await import("@/server/services/performance/performance-rollups");
    const [created] = await db
      .insert(schema.performanceAccounts)
      .values({
        institution: "Invented carry",
        accountType: "brokerage",
        accountLabel: "Invented carry B",
        ownershipType: "individual",
        parentCategory: "Portfolio",
      })
      .returning({ id: schema.performanceAccounts.id });
    const [open] = await db
      .insert(schema.accountPerformance)
      .values({
        year: 2031,
        institution: "Invented carry",
        accountLabel: "Invented carry B",
        parentCategory: "Portfolio",
        performanceAccountId: created!.id,
        beginningBalance: "1100",
        totalContributions: "0",
        yearlyGainLoss: "0",
        endingBalance: "1100",
      })
      .returning({ id: schema.accountPerformance.id });
    const lifetimes = {
      lifetimeGains: "100",
      lifetimeContributions: "0",
      lifetimeMatch: "0",
    };
    for (const category of ["Brokerage", "Portfolio"])
      await db.insert(schema.annualPerformance).values([
        {
          year: 2030,
          category,
          beginningBalance: "1000",
          totalContributions: "0",
          yearlyGainLoss: "100",
          endingBalance: "1100",
          ...lifetimes,
          isFinalized: true,
        },
        {
          year: 2031,
          category,
          beginningBalance: "1100",
          totalContributions: "0",
          yearlyGainLoss: "0",
          endingBalance: "1100",
          ...lifetimes,
          isCurrentYear: true,
        },
      ]);

    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let read!: () => void;
    const reading = new Promise<void>((r) => (read = r));
    // 2031's rebuild after an account edit there (+50 gain): it reads 2030's
    // lifetimes, then waits here before its first rollup write.
    const rebuilding = db.transaction(async (tx) => {
      const before = await captureYearRollups(tx, 2031);
      await tx
        .update(schema.accountPerformance)
        .set({ yearlyGainLoss: "50", endingBalance: "1150" })
        .where(eq(schema.accountPerformance.id, open!.id));
      const paused = new Proxy(tx, {
        get(target, key, receiver) {
          if (key !== "update") return Reflect.get(target, key, receiver);
          return (table: typeof schema.annualPerformance) => ({
            set: (values: Partial<typeof table.$inferInsert>) => ({
              where: async (where: ReturnType<typeof eq>) => {
                read();
                await held;
                return target.update(table).set(values).where(where);
              },
            }),
          });
        },
      });
      await syncYearRollups(paused, before);
    });
    rebuilding.catch(() => {}); // awaited below
    await reading;
    // An edit to finalized 2030's Brokerage row (+30 gain), carried into
    // 2031's lifetimes; it holds only 2030's lock until it carries.
    const { id: finalizedRow } = await one(
      "SELECT id FROM annual_performance WHERE year = 2030 AND category = 'Brokerage'",
    );
    let ended = false;
    const editing = app.caller.performance
      .updateAnnual({
        id: Number(finalizedRow),
        yearlyGainLoss: "130",
        endingBalance: "1130",
      })
      .finally(() => (ended = true));
    editing.catch(() => {}); // awaited below
    try {
      // The rebuild goes on once the edit has ended or waits on a year lock.
      const deadline = Date.now() + 10_000;
      for (;;) {
        const waiting = await admin.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event = 'advisory' AND query LIKE '%pg_advisory_xact_lock%'",
        );
        if (ended || waiting.rowCount) break;
        if (Date.now() > deadline)
          throw new Error("the edit neither ended nor waited on a year lock");
        await new Promise((r) => setTimeout(r, 20));
      }
    } finally {
      release();
    }
    await Promise.all([rebuilding, editing]);
    // 2030's lifetime 130, then 2031's 50.
    for (const category of ["Brokerage", "Portfolio"])
      expect(
        await one(
          "SELECT lifetime_gains FROM annual_performance WHERE year = 2031 AND category = $1",
          [category],
        ),
      ).toEqual({ lifetime_gains: "180.00" });
  });
});
