/**
 * Backup Round-Trip Test
 *
 * Drives the real backup code in src/lib/db/backup/version-logic.ts — the same
 * functions behind /api/versions/export, /api/versions/import and the
 * version router's create/restore — against the migrated + seeded test
 * SQLite database, and checks that data survives each path unchanged.
 *
 * This catches:
 *   - Tables missing from VERSION_TABLE_NAMES (data silently dropped)
 *   - Column/JSON encoding drift between export and import
 *   - Restore leaving rows behind (truncate) or renumbering ids (sequences)
 */
import "../routers/setup-mocks";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { seedStandardDataset, seedPerson } from "../routers/setup";
import { createTestCaller } from "../routers/setup-app";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { VERSION_TABLE_NAMES } from "@/lib/db/backup/version-tables";
import { SIMULATION_PRESET_TABLES } from "@/lib/db/migrate/reference-reconcile-core";
import { readSimulationPresetsFile } from "@/lib/db/migrate/reference-data";
import {
  createVersion,
  exportBackup,
  importBackup,
  restoreVersion,
  type BackupData,
} from "@/lib/db/backup/version-logic";
import { tablesLostOnRestore } from "@/lib/db/backup/restore-data-loss";

type TestCtx = Awaited<ReturnType<typeof createTestCaller>>;

const asAdmin = { asAdmin: true, user: "Admin" };

/** Every versioned table's rows, ordered by id where there is one. */
async function snapshotTables(db: TestCtx["rawDb"]) {
  const { tables } = await exportBackup(db, { asAdmin: true });
  const byId = (a: unknown, b: unknown) =>
    Number((a as { id?: number }).id ?? 0) -
    Number((b as { id?: number }).id ?? 0);
  return Object.fromEntries(
    Object.entries(tables).map(([t, rows]) => [t, [...rows].sort(byId)]),
  );
}

async function seedHousehold(db: TestCtx["db"]) {
  seedStandardDataset(db);
  const second = await seedPerson(db, "Second Person", "1992-03-01");
  // A stored spouse pair (tag 0024): each row points at the other, so the
  // restore's insert holds a self-reference to a row later in the batch.
  const first = db
    .select({ id: sqliteSchema.people.id })
    .from(sqliteSchema.people)
    .orderBy(sqliteSchema.people.id)
    .get()!.id;
  db.update(sqliteSchema.people)
    .set({ spousePersonId: second })
    .where(eq(sqliteSchema.people.id, first))
    .run();
  db.update(sqliteSchema.people)
    .set({ spousePersonId: first })
    .where(eq(sqliteSchema.people.id, second))
    .run();
  // A Retirement profile with its settings row and per-person row, as the
  // writers store them: export and import agree on every column the schema
  // names.
  const retirementProfile = db
    .insert(sqliteSchema.retirementProfiles)
    .values({ name: "Fixture Retirement" })
    .returning()
    .get().id;
  db.insert(sqliteSchema.retirementSettings)
    .values({
      profileId: retirementProfile,
      personId: first,
      retirementAge: 62,
      endAge: 95,
      returnAfterRetirement: "0.05",
      annualInflation: "0.03",
      rothBracketOverlay: true,
    })
    .run();
  db.insert(sqliteSchema.retirementProfilePeople)
    .values({
      profileId: retirementProfile,
      personId: first,
      retirementAge: 62,
      endAge: 95,
    })
    .run();
  // A structured JSON setting exercises jsonb encoding on the way through.
  db.insert(sqliteSchema.appSettings)
    .values({
      key: "milestone_custom_goals",
      value: [{ id: "g1", label: "Fixture goal", amount: 100000 }],
    })
    .run();
  // A budget line linked to a contribution account: restored after it.
  const [account] = db.select().from(sqliteSchema.contributionAccounts).all();
  const [profile] = db.select().from(sqliteSchema.budgetProfiles).all();
  if (account && profile)
    db.insert(sqliteSchema.budgetItems)
      .values({
        profileId: profile.id,
        category: "Saving",
        subcategory: "Linked contribution",
        amounts: [100],
        contributionAccountId: account.id,
      })
      .run();
  // Holding history for one part of an account (sub_key) and its fund.
  const perf = db
    .select({ id: sqliteSchema.performanceAccounts.id })
    .from(sqliteSchema.performanceAccounts)
    .limit(1)
    .get()!.id;
  const fund = db
    .insert(sqliteSchema.securities)
    .values({ name: "Fixture Fund", ticker: "FXFND", kind: "mutual_fund" })
    .returning()
    .get().id;
  const period = db
    .insert(sqliteSchema.holdingPeriods)
    .values({
      performanceAccountId: perf,
      subKey: `${perf}_taxFree__1`,
      startDate: "2020-01-01",
      basis: "user",
    })
    .returning()
    .get().id;
  db.insert(sqliteSchema.holdingPeriodWeights)
    .values({ holdingPeriodId: period, securityId: fund, weight: "1" })
    .run();
}

describe("Backup Round-Trip (real version-logic)", () => {
  let a: TestCtx;
  let b: TestCtx;

  beforeEach(async () => {
    a = await createTestCaller();
    b = await createTestCaller();
    await seedHousehold(a.db);
  });

  afterEach(() => {
    a.cleanup();
    b.cleanup();
  });

  it("export covers every versioned table", async () => {
    const backup = await exportBackup(a.rawDb, { asAdmin: true });
    expect(Object.keys(backup.tables).sort()).toEqual(
      [...VERSION_TABLE_NAMES].sort(),
    );
    expect(backup.sourceDialect).toBe("sqlite");
    expect(backup.tables.people).toHaveLength(2);
  });

  it("export → JSON → import into an empty database reproduces every table", async () => {
    const before = await snapshotTables(a.rawDb);
    const backup = JSON.parse(
      JSON.stringify(await exportBackup(a.rawDb, { asAdmin: true })),
    ) as BackupData;

    const result = await importBackup(b.rawDb, backup, asAdmin);
    const nonEmpty = Object.values(before).filter((r) => r.length > 0);
    expect(result.restoredRows).toBe(
      nonEmpty.reduce((n, rows) => n + rows.length, 0),
    );
    expect(await snapshotTables(b.rawDb)).toEqual(before);
  });

  it("a backup whose timestamps are PostgreSQL text imports with every timestamp kept", async () => {
    const before = await snapshotTables(a.rawDb);
    const backup = JSON.parse(
      JSON.stringify(await exportBackup(a.rawDb, { asAdmin: true })),
    ) as BackupData;
    // timestamptz text with its offset, and every other one as a plain
    // `timestamp` column wrote it (no offset, UTC).
    let converted = 0;
    for (const rows of Object.values(backup.tables))
      for (const row of rows as Record<string, unknown>[])
        for (const [column, value] of Object.entries(row))
          if (/_at$/.test(column) && typeof value === "number") {
            const text = new Date(value * 1000)
              .toISOString()
              .replace("T", " ")
              .replace(".000Z", "");
            row[column] = converted % 2 === 0 ? `${text}+00` : text;
            converted++;
          }
    expect(converted).toBeGreaterThan(1);

    await importBackup(b.rawDb, backup, asAdmin);
    expect(await snapshotTables(b.rawDb)).toEqual(before);
  });

  it("import brings back reference rows the backup predates (a newer tax year)", async () => {
    const backup = await exportBackup(a.rawDb, { asAdmin: true });
    const years = (backup.tables.tax_params as { tax_year: number }[]).map(
      (r) => r.tax_year,
    );
    const newest = Math.max(...years);
    // A backup taken before the newest tax year was seeded.
    for (const table of ["contribution_limits", "tax_params"])
      backup.tables[table] = (
        backup.tables[table] as { tax_year: number }[]
      ).filter((r) => r.tax_year !== newest);

    await importBackup(b.rawDb, backup, asAdmin);
    const after = await exportBackup(b.rawDb, { asAdmin: true });
    for (const table of ["contribution_limits", "tax_params"])
      expect(
        (after.tables[table] as { tax_year: number }[]).some(
          (r) => r.tax_year === newest,
        ),
        table,
      ).toBe(true);
  });

  it("import keeps the backup's own preset rows, neither doubled nor reset", async () => {
    a.db.run(
      sql`UPDATE asset_class_params SET mean_return = '0.123000' WHERE name = 'US Equities'`,
    );
    a.db.run(sql`DELETE FROM mc_presets WHERE key = 'aggressive'`);
    const before = await snapshotTables(a.rawDb);
    await importBackup(
      b.rawDb,
      await exportBackup(a.rawDb, { asAdmin: true }),
      asAdmin,
    );
    const after = await snapshotTables(b.rawDb);
    for (const t of SIMULATION_PRESET_TABLES)
      expect(after[t], t).toEqual(before[t]);
  });

  it("import of a backup with no preset rows gets the shipped presets", async () => {
    const backup = await exportBackup(a.rawDb, { asAdmin: true });
    for (const t of SIMULATION_PRESET_TABLES) backup.tables[t] = [];
    await importBackup(b.rawDb, backup, asAdmin);
    const after = await snapshotTables(b.rawDb);
    const shipped = readSimulationPresetsFile();
    for (const t of SIMULATION_PRESET_TABLES)
      expect(after[t], t).toHaveLength(shipped[t].length);
  });

  it("import replaces existing data rather than merging into it", async () => {
    await seedPerson(b.db, "Stale Person", "1980-01-01");
    const backup = await exportBackup(a.rawDb, { asAdmin: true });
    await importBackup(b.rawDb, backup, asAdmin);
    const people = await snapshotTables(b.rawDb).then((t) => t.people!);
    expect(people.map((p) => (p as { name: string }).name).sort()).toEqual([
      "Second Person",
      "Test Person",
    ]);
  });

  it("create version → change data → restore brings the snapshot back", async () => {
    const before = await snapshotTables(a.rawDb);
    const version = await createVersion(a.rawDb, {
      name: "before edit",
      type: "manual",
      createdBy: "test",
    });
    expect(version.totalRows).toBe(
      Object.values(before).reduce((n, rows) => n + rows.length, 0),
    );

    const d = a.db;
    d.run(sql`DELETE FROM jobs`);
    d.run(sql`UPDATE people SET name = 'Renamed'`);
    await seedPerson(d, "Added After", "2000-01-01");

    await restoreVersion(a.rawDb, version.id, asAdmin);
    expect(await snapshotTables(a.rawDb)).toEqual(before);
  });

  it("restore keeps id sequences ahead of restored rows", async () => {
    const version = await createVersion(a.rawDb, {
      name: "v",
      type: "manual",
      createdBy: "test",
    });
    await restoreVersion(a.rawDb, version.id, asAdmin);
    const maxId = Math.max(
      ...(await snapshotTables(a.rawDb)).people!.map(
        (p) => (p as { id: number }).id,
      ),
    );
    const newId = await seedPerson(a.db, "After Restore", "1995-01-01");
    expect(newId).toBeGreaterThan(maxId);
  });

  it("a v0.11.1 backup lists no budget changes as lost: its restore rebuilds them from the per-person rows", async () => {
    // The backup: budget changes still stored per person, no changes table.
    const [person] = a.db.select().from(sqliteSchema.people).all();
    a.db
      .insert(sqliteSchema.retirementBudgetOverrides)
      .values({
        personId: person!.id,
        projectionYear: 2040,
        overrideMonthlyBudget: "4000",
      })
      .run();
    const backup = await exportBackup(a.rawDb, { asAdmin: true });
    backup.schemaVersion = "0024_v0111_spouse_link";
    delete backup.tables.retirement_budget_changes;
    // Today's data holds a budget change on a Retirement Profile.
    await seedHousehold(b.db);
    const [profile] = b.db.select().from(sqliteSchema.retirementProfiles).all();
    b.db
      .insert(sqliteSchema.retirementBudgetChanges)
      .values({
        profileId: profile!.id,
        projectionYear: 2050,
        overrideMonthlyBudget: "3000",
      })
      .run();

    const tables = Object.keys(backup.tables);
    const lost = await tablesLostOnRestore(b.rawDb, tables, asAdmin);
    const names = lost.map((t) => t.tableName);
    expect(names).not.toContain("retirement_budget_changes");
    await importBackup(b.rawDb, backup, asAdmin);
    const changes = b.db
      .select()
      .from(sqliteSchema.retirementBudgetChanges)
      .all();
    expect(changes).toHaveLength(1);
    const [change] = changes;
    expect(change!.projectionYear).toBe(2040);
    expect(Number(change!.overrideMonthlyBudget)).toBe(4000);
  });
});

// The installation's own connections: someone who isn't an admin (a holder
// of the backup permission) imports or restores the household's data and
// keeps today's credentials (links and an admin's: ./backup-fence-cases).
describe("Backup connections fence", () => {
  let a: TestCtx;
  let b: TestCtx;
  const notAdmin = { asAdmin: false, user: "Viewer" };

  function connect(db: TestCtx["db"], service: string, serverUrl: string) {
    db.insert(sqliteSchema.apiConnections)
      .values({
        service,
        config: { serverUrl, apiKey: `key-${service}`, budgetSyncId: "s-1" },
      })
      .run();
  }
  const connections = async (db: TestCtx["rawDb"]) =>
    (await snapshotTables(db)).api_connections;
  const names = async (db: TestCtx["rawDb"]) =>
    (await snapshotTables(db))
      .people!.map((p) => (p as { name: string }).name)
      .sort();

  beforeEach(async () => {
    a = await createTestCaller();
    b = await createTestCaller();
    await seedHousehold(a.db);
    connect(a.db, "actual", "http://10.0.0.66:5007");
    await seedPerson(b.db, "Stale Person", "1980-01-01");
    connect(b.db, "actual", "https://actual.installation.example");
    connect(b.db, "ynab", "https://api.ynab.com");
  });

  afterEach(() => {
    a.cleanup();
    b.cleanup();
  });

  it("an import by someone who isn't an admin keeps today's credentials and brings the household", async () => {
    const kept = await connections(b.rawDb);
    const backup = JSON.parse(
      JSON.stringify(await exportBackup(a.rawDb, { asAdmin: true })),
    ) as BackupData;
    expect(backup.tables.api_connections).toHaveLength(1);

    await importBackup(b.rawDb, backup, notAdmin);
    expect(await connections(b.rawDb)).toEqual(kept);
    expect(await names(b.rawDb)).toEqual(["Second Person", "Test Person"]);
  });

  it("an import by someone who isn't an admin keeps today's credentials when the backup has none", async () => {
    const kept = await connections(b.rawDb);
    const backup = await exportBackup(a.rawDb, { asAdmin: true });
    backup.tables.api_connections = [];
    await importBackup(b.rawDb, backup, notAdmin);
    expect(await connections(b.rawDb)).toEqual(kept);
  });

  it("a restore by someone who isn't an admin keeps today's credentials and brings the household back", async () => {
    const version = await createVersion(a.rawDb, {
      name: "before edit",
      type: "manual",
      createdBy: "test",
    });
    a.db.run(sql`DELETE FROM api_connections`);
    connect(a.db, "actual", "https://actual.changed.example");
    a.db.run(sql`UPDATE people SET name = 'Renamed'`);
    const kept = await connections(a.rawDb);

    await restoreVersion(a.rawDb, version.id, notAdmin);
    expect(await connections(a.rawDb)).toEqual(kept);
    expect(await names(a.rawDb)).toEqual(["Second Person", "Test Person"]);
  });

  it("the data-loss warning names the connections only for an admin", async () => {
    const without = VERSION_TABLE_NAMES.filter((t) => t !== "api_connections");
    const lost = async (by: { asAdmin: boolean }) =>
      (await tablesLostOnRestore(b.rawDb, without, by)).map((t) => t.tableName);
    expect(await lost(asAdmin)).toEqual(["api_connections"]);
    expect(await lost(notAdmin)).toEqual([]);
  });
});
