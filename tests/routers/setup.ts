/**
 * Router test harness — creates an isolated SQLite database for each test suite,
 * applies migrations, and provides a tRPC caller with admin/viewer sessions.
 *
 * Usage:
 *   const { caller, db, cleanup } = await createTestCaller();
 *   const result = await caller.budget.listProfiles();
 *   cleanup();
 */
// First: a per-process ENCRYPTION_KEY, before any module that imports
// src/lib/crypto.ts (sync-connections tests encrypt API credentials).
import "./test-encryption-key";
import { withAsyncTransactions } from "@/lib/db/sqlite-transactions";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { eq } from "drizzle-orm";
import { afterAll, vi } from "vitest";
import type { Session } from "next-auth";
import type { CreateRouterOptions } from "@trpc/server/unstable-core-do-not-import";
import { openTestSqlite } from "../helpers/db-harness";
import type { Permission } from "@/lib/config/permissions";
import { releaseTopLevelTestDb, setTopLevelTestDb } from "./setup-mocks";
import {
  closePostgresTestDatabases,
  DROP_WAIT_MS,
  openPostgresTestDatabase,
  ROUTERS_ON_POSTGRES,
} from "./postgres-router-db";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  SK_ACTIVE_RETIREMENT_PROFILE_ID,
  SK_ACTIVE_SALARY_PROFILE_ID,
} from "@/lib/constants/settings-keys";
import type { SalaryEntry } from "@/lib/db/shapes/salary-entry-defaults";
import type { PortfolioTaxType } from "@/lib/config/enum-values";

// Import schema for SQLite
import * as sqliteSchema from "@/lib/db/schema-sqlite";

// The tRPC caller factory. The routers a test calls come from the test
// (createTestCallerFor); the app router import serves only createTestCaller.
import { createCallerFactory, createTRPCRouter } from "@/server/trpc";
import type { Context } from "@/server/trpc";
import { appRouter } from "@/server/routers";

// File-level: runs after the file's own hooks, so every caller's database
// is dropped before the file's process exits.
if (ROUTERS_ON_POSTGRES) afterAll(closePostgresTestDatabases, DROP_WAIT_MS);

// Type alias — the caller factory expects the PG-typed db, but at runtime we pass SQLite.
// This is the same pattern used in production (schema.ts does `as typeof pg`).
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type * as pgSchema from "@/lib/db/schema-pg";

type DbType = NodePgDatabase<typeof pgSchema>;

export const adminSession: Session = {
  user: {
    id: "test-admin",
    name: "Test Admin",
    email: "admin@test.local",
    role: "admin",
    permissions: [],
  },
  expires: "2099-12-31T23:59:59.999Z",
};

export const viewerSession: Session = {
  user: {
    id: "test-viewer",
    name: "Test Viewer",
    email: "viewer@test.local",
    role: "viewer",
    permissions: [],
  },
  expires: "2099-12-31T23:59:59.999Z",
};

export function createViewerSessionWithPermissions(
  permissions: Permission[],
): Session {
  return {
    user: {
      id: "test-viewer",
      name: "Test Viewer",
      email: "viewer@test.local",
      role: "viewer",
      permissions,
    },
    expires: "2099-12-31T23:59:59.999Z",
  };
}

/** A router's caller factory, as `createCallerFactory(router)` returns it. */
type CallerFactory<TCaller> = (ctx: Context) => TCaller;

interface TestCaller<TCaller> {
  caller: TCaller;
  db: BetterSQLite3Database<typeof sqliteSchema>;
  rawDb: DbType;
  sqlite: InstanceType<typeof Database>;
  cleanup: () => void;
}

/** The date a test caller's requests run on (the router baseline's
 *  BASELINE_NOW): the same answer on every day the suite runs. */
export const TEST_NOW = new Date("2026-03-07T18:00:00.000Z");

/** Open callers holding the clock this module froze. */
let clockHolders = 0;

/**
 * The test's `createTestCaller` for the routers it calls: a test names those
 * routers and imports only their modules, so its module graph is theirs and
 * not the whole server's.
 *
 *   const createTestCaller = createTestCallerFor({ budget: budgetRouter });
 *
 * A top-level `people` or `jobs` comes from `...peopleProcedures` or
 * `...jobsProcedures`. A test that crosses most routers builds its caller
 * from the app router in `setup-app.ts` instead.
 */
export function createTestCallerFor<TRoutes extends CreateRouterOptions>(
  routes: TRoutes,
) {
  return bindTestCaller(createCallerFactory(createTRPCRouter(routes)));
}

/** `createTestCaller` over the app router. */
export const createTestCaller = bindTestCaller(createCallerFactory(appRouter));

/**
 * The test environment a `createTestCaller` creates, over a caller factory
 * (`createCallerFactory(router)`):
 * - A temp SQLite database with all migrations applied
 * - A tRPC caller bound to an admin session (or `null`: signed out)
 * - A cleanup function to close the DB
 * - The clock (`Date` only) held at TEST_NOW until the last open caller
 *   is cleaned up. A test that already fakes the clock keeps its own;
 *   `{ realTime: true }` leaves the real clock.
 */
export function bindTestCaller<TCaller>(callerFactory: CallerFactory<TCaller>) {
  return (
    session: Session | null = adminSession,
    options: { realTime?: boolean } = {},
  ) => openTestCaller(callerFactory, session, options);
}

async function openTestCaller<TCaller>(
  callerFactory: CallerFactory<TCaller>,
  session: Session | null,
  options: { realTime?: boolean },
): Promise<TestCaller<TCaller>> {
  // A clock the test faked itself (none of ours open) is the test's own.
  const ownClock = clockHolders === 0 && vi.isFakeTimers();
  const holdsClock = !options.realTime && !ownClock;
  if (holdsClock) {
    if (!vi.isFakeTimers())
      vi.useFakeTimers({ toFake: ["Date"], now: TEST_NOW });
    clockHolders++;
  }
  let released = false;
  const releaseClock = () => {
    if (holdsClock && !released) {
      released = true;
      clockHolders--;
      if (clockHolders === 0) vi.useRealTimers();
    }
  };
  if (ROUTERS_ON_POSTGRES) {
    const pg = await createPostgresTestCaller(callerFactory, session);
    return {
      ...pg,
      cleanup: () => {
        releaseClock();
        pg.cleanup();
      },
    };
  }
  // A fresh in-memory copy of the migrated, seeded template (built once
  // per worker — see openTestSqlite).
  const sqlite = openTestSqlite();

  const plainDb = drizzle(sqlite, { schema: sqliteSchema });

  // The same transactions a SQLite install runs: real commit and rollback.
  const db = withAsyncTransactions(plainDb, sqlite);

  // Cast to PG type (same pattern as production schema.ts)
  // eslint-disable-next-line no-restricted-syntax -- Drizzle ORM requires this cast for SQLite-to-PG type compatibility in test harness
  const rawDb = db as unknown as DbType;

  // Create tRPC caller
  const caller = callerFactory({
    db: rawDb,
    session,
    demoSchema: null,
  });

  // logMutation (trpc.ts) writes through the top-level db: into this one.
  setTopLevelTestDb(db);

  const cleanup = () => {
    releaseClock();
    // Audit writes stop with this db; a later caller's db stays current.
    releaseTopLevelTestDb(db);
    try {
      sqlite.close();
    } catch {
      // Already closed
    }
  };

  return { caller, db, rawDb, sqlite, cleanup };
}

/** createTestCaller on PostgreSQL (postgres-router-db.ts): the procedures
 *  run on the app's PostgreSQL db; `db` and `sqlite` keep SQLite's shape
 *  over the same database, for the seed helpers. */
async function createPostgresTestCaller<TCaller>(
  callerFactory: CallerFactory<TCaller>,
  session: Session | null,
): Promise<TestCaller<TCaller>> {
  const pgTest = await openPostgresTestDatabase();
  // eslint-disable-next-line no-restricted-syntax -- better-sqlite3's surface over PostgreSQL, for the SQLite-typed seed helpers
  const sqlite = pgTest.sqlite as unknown as InstanceType<typeof Database>;
  const db = drizzle(sqlite, { schema: sqliteSchema });
  // eslint-disable-next-line no-restricted-syntax -- the app's db type; node-postgres drizzle with the PostgreSQL schema
  const rawDb = pgTest.db as unknown as DbType;
  const caller = callerFactory({ db: rawDb, session, demoSchema: null });
  setTopLevelTestDb(rawDb, pgTest.pool);
  const cleanup = () => {
    releaseTopLevelTestDb(rawDb);
    pgTest.drop();
  };
  return { caller, db, rawDb, sqlite, cleanup };
}

/**
 * Seed a person into the test database (many routers require at least one person).
 *
 * Default DOB is deliberately mid-year: `new Date("YYYY-01-01")` parses as
 * UTC midnight, which `.getFullYear()` reads back as the PRIOR year in any
 * timezone behind UTC — so a Jan-1 fixture makes engine-projected years
 * (retirement year, RMD year, …) shift by one between a US-local test run
 * and a UTC one. A June date is the same year everywhere. (Tests are also
 * pinned to `TZ=UTC` in vitest.config.ts; this is belt-and-braces.)
 */
export async function seedPerson(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  name = "Test Person",
  dateOfBirth = "1990-06-15",
): Promise<number> {
  const result = db
    .insert(sqliteSchema.people)
    .values({ name, dateOfBirth })
    .returning({ id: sqliteSchema.people.id })
    .get();
  return result.id;
}

/**
 * Seed a first Retirement Profile directly, mirroring what step A's real
 * migration backfill does for an already-existing household: create the
 * `retirement_profiles` row, then point every existing `retirement_settings`
 * row at it. Router tests need this because there is no bare `create` on
 * `retirement.retirementProfiles` — the only creation path is `duplicate`,
 * which needs a real profile to clone FROM, so tests exercising duplicate/
 * update/delete have to bootstrap their first profile the same way a real
 * pre-migration install did, not through the router under test.
 */
export async function seedRetirementProfile(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  name = "Current Plan",
): Promise<number> {
  const profile = db
    .insert(sqliteSchema.retirementProfiles)
    .values({ name })
    .returning({ id: sqliteSchema.retirementProfiles.id })
    .get();
  db.update(sqliteSchema.retirementSettings)
    .set({ profileId: profile.id })
    .run();
  return profile.id;
}

/** After settings rows seeded with no profile: the first Retirement profile,
 *  active, holding them, and each person's own row with their settings row's
 *  ages and Social Security and the given raise rate, as an install has them
 *  after tag 0028 (the raise rate's only copy is that row). */
export function seedFirstProfileWithRaise(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  salaryAnnualIncrease: string,
): number {
  const { id: profileId } = db
    .insert(sqliteSchema.retirementProfiles)
    .values({ name: "Current Plan" })
    .returning({ id: sqliteSchema.retirementProfiles.id })
    .get();
  db.update(sqliteSchema.retirementSettings).set({ profileId }).run();
  db.insert(sqliteSchema.appSettings)
    .values({ key: SK_ACTIVE_RETIREMENT_PROFILE_ID, value: profileId })
    .run();
  for (const s of db.select().from(sqliteSchema.retirementSettings).all())
    db.insert(sqliteSchema.retirementProfilePeople)
      .values({
        profileId,
        personId: s.personId,
        retirementAge: s.retirementAge,
        endAge: s.endAge,
        socialSecurityMonthly: s.socialSecurityMonthly,
        ssStartAge: s.ssStartAge,
        salaryAnnualIncrease,
      })
      .run();
  return profileId;
}

/** Seed a `retirement_profile_people` row directly — the per-person side of
 *  the completeness invariant (every profile holds a row for every person).
 *  Mirrors seedRetirementProfile: real installs get these from the real
 *  migration/duplicate/person-create fan-out; tests exercising `duplicate`
 *  need at least one already in place to clone FROM. */
export async function seedRetirementProfilePerson(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  profileId: number,
  personId: number,
  overrides: Partial<{
    retirementAge: number;
    endAge: number;
    ssStartAge: number | null;
    ruleOf55Override: boolean | null;
    salaryAnnualIncrease: string | null;
  }> = {},
): Promise<number> {
  const result = db
    .insert(sqliteSchema.retirementProfilePeople)
    .values({
      profileId,
      personId,
      retirementAge: overrides.retirementAge ?? 65,
      endAge: overrides.endAge ?? 95,
      ssStartAge: overrides.ssStartAge ?? null,
      ruleOf55Override: overrides.ruleOf55Override ?? null,
      salaryAnnualIncrease: overrides.salaryAnnualIncrease ?? null,
    })
    .returning({ id: sqliteSchema.retirementProfilePeople.id })
    .get();
  return result.id;
}

/**
 * Seed a budget profile with optional items.
 */
export async function seedBudgetProfile(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  name = "Test Budget",
  isActive = true,
): Promise<number> {
  const result = db
    .insert(sqliteSchema.budgetProfiles)
    .values({
      name,
      isActive,
      columnLabels: ["Standard"],
    })
    .returning({ id: sqliteSchema.budgetProfiles.id })
    .get();
  return result.id;
}

/**
 * Write this job's entry into whichever Salary Profile is currently
 * globally-active, so every seedJob call keeps producing a job that
 * resolves to a real salary by default — a job carries no salary of its
 * own any more, so SOME Salary Profile has to carry it, and callers that
 * don't care which one get whatever's already active.
 *
 * Migrations always leave a baseline profile active post-migration (e.g.
 * "Every salary follows its job record" — see 0008_kill_live_sentinel),
 * so the active-profile row already exists before any test runs; this
 * merges into THAT row rather than fighting over a separate one. Only a
 * genuinely fresh DB with no active setting at all gets a brand-new
 * profile created and activated here.
 */
function seedDefaultSalaryProfileEntry(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  jobId: number,
  entry: SalaryEntry,
): number {
  const settingRow = db
    .select()
    .from(sqliteSchema.appSettings)
    .where(eq(sqliteSchema.appSettings.key, SK_ACTIVE_SALARY_PROFILE_ID))
    .get();
  const activeId = settingRow ? Number(settingRow.value) : NaN;
  const activeProfile = Number.isFinite(activeId)
    ? db
        .select()
        .from(sqliteSchema.salaryProfiles)
        .where(eq(sqliteSchema.salaryProfiles.id, activeId))
        .get()
    : undefined;

  if (activeProfile) {
    const salaries = {
      ...(activeProfile.salaries as Record<string, SalaryEntry>),
      [String(jobId)]: entry,
    };
    db.update(sqliteSchema.salaryProfiles)
      .set({ salaries })
      .where(eq(sqliteSchema.salaryProfiles.id, activeProfile.id))
      .run();
    return activeProfile.id;
  }

  const created = db
    .insert(sqliteSchema.salaryProfiles)
    .values({
      name: "Test Default Salary Profile",
      salaries: { [String(jobId)]: entry },
    })
    .returning({ id: sqliteSchema.salaryProfiles.id })
    .get();
  if (settingRow) {
    db.update(sqliteSchema.appSettings)
      .set({ value: String(created.id) })
      .where(eq(sqliteSchema.appSettings.key, SK_ACTIVE_SALARY_PROFILE_ID))
      .run();
  } else {
    db.insert(sqliteSchema.appSettings)
      .values({
        key: SK_ACTIVE_SALARY_PROFILE_ID,
        value: String(created.id),
      })
      .run();
  }
  return created.id;
}

/** Genuine `jobs` columns post-Stage-B-trim — everything else a caller
 *  passes to seedJob is a Salary Profile entry field, routed to
 *  seedDefaultSalaryProfileEntry instead (see below). Written as an
 *  explicit Omit (rather than intersecting with `Partial<jobs.$inferInsert>`
 *  directly) so this stays correct whether or not schema-sqlite.ts has
 *  already been regenerated to drop the payroll-config columns — some of
 *  those columns' OLD types (e.g. additionalFedWithholding as text) would
 *  otherwise collide with the Salary Profile entry's field types (a number)
 *  under the same key name. */
type JobColumnOverrides = Omit<
  Partial<typeof sqliteSchema.jobs.$inferInsert>,
  | "payPeriod"
  | "payWeek"
  | "anchorPayDate"
  | "budgetPeriodsPerMonth"
  | "w4FilingStatus"
  | "w4Box2cChecked"
  | "additionalFedWithholding"
  | "bonusMonth"
  | "bonusDayOfMonth"
>;

/** Convenience overrides for the Salary Profile entry seedJob writes for
 *  its job — every field on SalaryEntry, plus the pre-existing
 *  string-typed comp convenience fields (annualSalary/bonusPercent/
 *  bonusMultiplier) this helper always accepted. */
type SalaryEntryOverrides = Partial<
  Omit<
    SalaryEntry,
    | "salary"
    | "bonusPercent"
    | "bonusMultiplier"
    | "monthsInBonusYear"
    | "bonusOverride"
  >
> & {
  annualSalary?: string;
  bonusPercent?: string;
  bonusMultiplier?: string;
  monthsInBonusYear?: number;
  /** A set bonus; an amount alone is set for the test clock's year (the request's year). */
  bonusOverride?: number | SalaryEntry["bonusOverride"];
};

/**
 * Seed a job for a person.
 *
 * A job carries no salary/bonus/payroll-config of its own any more —
 * `annualSalary`/`bonusPercent`/`bonusMultiplier`/`monthsInBonusYear` plus
 * the payroll-config fields (payPeriod, payWeek, anchorPayDate,
 * budgetPeriodsPerMonth, w4FilingStatus, w4Box2cChecked,
 * additionalFedWithholding, bonusMonth, bonusDayOfMonth) here are convenience fields (defaulting to
 * the same values this helper always defaulted to, for the ones that
 * existed pre-Stage-B), written as a complete entry into the shared default
 * Salary Profile (see seedDefaultSalaryProfileEntry) instead of a job
 * column, so every existing call site keeps working unchanged. See
 * resolveCompensation's docblock (lib/pure/household/compensation.ts) for why a job
 * needs a Salary Profile entry to resolve to anything but $0.
 */
export function seedJob(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
  overrides: JobColumnOverrides & SalaryEntryOverrides = {},
): number {
  const {
    annualSalary,
    bonusPercent,
    bonusMultiplier,
    monthsInBonusYear,
    bonusOverride,
    payPeriod,
    salaryDivisor,
    payWeek,
    anchorPayDate,
    budgetPeriodsPerMonth,
    w4FilingStatus,
    w4Box2cChecked,
    additionalFedWithholding,
    bonusMonth,
    bonusDayOfMonth,
    extraPaycheckRouting,
    ...jobOverrides
  } = overrides;
  const result = db
    .insert(sqliteSchema.jobs)
    .values({
      personId,
      employerName: "TestCo",
      startDate: "2020-01-01",
      ...jobOverrides,
    })
    .returning({ id: sqliteSchema.jobs.id })
    .get();
  seedDefaultSalaryProfileEntry(db, result.id, {
    salary: Number(annualSalary ?? "120000"),
    bonusPercent: Number(bonusPercent ?? "0"),
    bonusMultiplier: Number(bonusMultiplier ?? "1"),
    monthsInBonusYear: monthsInBonusYear ?? 12,
    bonusOverride:
      typeof bonusOverride === "number"
        ? { amount: bonusOverride, year: new Date().getFullYear() }
        : (bonusOverride ?? null),
    payPeriod: payPeriod ?? "biweekly",
    ...(salaryDivisor ? { salaryDivisor } : {}),
    payWeek: payWeek ?? "na",
    anchorPayDate: anchorPayDate ?? null,
    budgetPeriodsPerMonth: budgetPeriodsPerMonth ?? null,
    w4FilingStatus: w4FilingStatus ?? "MFJ",
    w4Box2cChecked: w4Box2cChecked ?? false,
    additionalFedWithholding: additionalFedWithholding ?? 0,
    bonusMonth: bonusMonth ?? null,
    bonusDayOfMonth: bonusDayOfMonth ?? null,
    extraPaycheckRouting: extraPaycheckRouting ?? null,
  });
  return result.id;
}

/**
 * Seed a budget item into a profile.
 */
export function seedBudgetItem(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  profileId: number,
  overrides: Partial<typeof sqliteSchema.budgetItems.$inferInsert> = {},
): number {
  const result = db
    .insert(sqliteSchema.budgetItems)
    .values({
      profileId,
      category: "Essentials",
      subcategory: "Groceries",
      amounts: [500],
      ...overrides,
    })
    .returning({ id: sqliteSchema.budgetItems.id })
    .get();
  return result.id;
}

/**
 * Seed a savings goal.
 */
export function seedSavingsGoal(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  overrides: Partial<typeof sqliteSchema.savingsGoals.$inferInsert> = {},
): number {
  const result = db
    .insert(sqliteSchema.savingsGoals)
    .values({
      name: "Emergency Fund",
      targetAmount: "10000",
      priority: 1,
      isActive: true,
      ...overrides,
    })
    .returning({ id: sqliteSchema.savingsGoals.id })
    .get();
  return result.id;
}

/**
 * Seed a goal's funding for one budget profile — funding
 * (allocationPercent/monthlyContribution) lives entirely on
 * savings_goal_profile_allocations, not on the goal itself, so any test
 * that wants a goal to resolve to a nonzero amount must seed this
 * explicitly for the profile it's testing against.
 */
export function seedSavingsGoalAllocation(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  goalId: number,
  profileId: number,
  overrides: Partial<
    typeof sqliteSchema.savingsGoalProfileAllocations.$inferInsert
  > = {},
): number {
  const result = db
    .insert(sqliteSchema.savingsGoalProfileAllocations)
    .values({
      goalId,
      budgetProfileId: profileId,
      allocationPercent: null,
      monthlyContribution: "0",
      ...overrides,
    })
    .returning({ id: sqliteSchema.savingsGoalProfileAllocations.id })
    .get();
  return result.id;
}

/**
 * Seed a performance account.
 */
export function seedPerformanceAccount(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  overrides: Partial<typeof sqliteSchema.performanceAccounts.$inferInsert> = {},
): number {
  const institution = overrides.institution ?? "Fidelity";
  const result = db
    .insert(sqliteSchema.performanceAccounts)
    .values({
      institution,
      accountType: "401k",
      accountLabel: `${institution} 401k Account`,
      ownershipType: "individual",
      parentCategory: "Retirement",
      ...overrides,
    })
    .returning({ id: sqliteSchema.performanceAccounts.id })
    .get();
  return result.id;
}

/**
 * Seed a portfolio snapshot with accounts.
 */
export function seedSnapshot(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  date = "2025-01-15",
  accounts: {
    performanceAccountId: number;
    amount: string;
    taxType?: PortfolioTaxType;
    institution?: string;
    accountType?: string;
    ownerPersonId?: number | null;
  }[] = [],
): number {
  const snap = db
    .insert(sqliteSchema.portfolioSnapshots)
    .values({ snapshotDate: date })
    .returning({ id: sqliteSchema.portfolioSnapshots.id })
    .get();
  for (const a of accounts) {
    db.insert(sqliteSchema.portfolioAccounts)
      .values({
        snapshotId: snap.id,
        performanceAccountId: a.performanceAccountId,
        amount: a.amount,
        taxType: a.taxType ?? "preTax",
        institution: a.institution ?? "Fidelity",
        accountType: a.accountType ?? "401k",
        ownerPersonId: a.ownerPersonId ?? null,
      })
      .run();
  }
  return snap.id;
}

/**
 * Seed an app setting key-value pair.
 */
export function seedAppSetting(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  key: string,
  value: (typeof sqliteSchema.appSettings.$inferInsert)["value"],
): void {
  db.insert(sqliteSchema.appSettings).values({ key, value }).run();
}

/**
 * Seed a contribution account.
 */
export function seedContributionAccount(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  overrides: Partial<
    typeof sqliteSchema.contributionAccounts.$inferInsert
  > = {},
): number {
  const result = db
    .insert(sqliteSchema.contributionAccounts)
    .values({
      // Accounts carry no value of their own: a Contribution Profile's
      // active fields give it one.
      accountType: "401k",
      parentCategory: "Retirement",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
      isActive: true,
      ownership: "individual",
      ...overrides,
    })
    .returning({ id: sqliteSchema.contributionAccounts.id })
    .get();
  return result.id;
}

/**
 * Seed a contribution profile.
 */
export function seedContributionProfile(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  overrides: Partial<
    typeof sqliteSchema.contributionProfiles.$inferInsert
  > = {},
): number {
  const result = db
    .insert(sqliteSchema.contributionProfiles)
    .values({
      name: "Default Profile",
      ...overrides,
    })
    .returning({ id: sqliteSchema.contributionProfiles.id })
    .get();
  return result.id;
}

/**
 * Seed a salary profile (the independent "what if I earned X" axis).
 */
export function seedSalaryProfile(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  overrides: Partial<typeof sqliteSchema.salaryProfiles.$inferInsert> = {},
): number {
  const result = db
    .insert(sqliteSchema.salaryProfiles)
    .values({
      name: "Default Salary Profile",
      salaries: {},
      ...overrides,
    })
    .returning({ id: sqliteSchema.salaryProfiles.id })
    .get();
  return result.id;
}

/**
 * Seed a full "standard" dataset: person + job + budget profile + items + savings goal + performance account + snapshot.
 * Returns all IDs for use in tests.
 */
export function seedStandardDataset(
  db: BetterSQLite3Database<typeof sqliteSchema>,
) {
  const personId = db
    .insert(sqliteSchema.people)
    .values({
      name: "Test Person",
      // Mid-year on purpose — see seedPerson's docblock.
      dateOfBirth: "1990-06-15",
      isPrimaryUser: true,
    })
    .returning({ id: sqliteSchema.people.id })
    .get().id;

  const jobId = seedJob(db, personId);

  const profileId = db
    .insert(sqliteSchema.budgetProfiles)
    .values({ name: "Main Budget", isActive: true, columnLabels: ["Standard"] })
    .returning({ id: sqliteSchema.budgetProfiles.id })
    .get().id;

  const itemIds = [
    seedBudgetItem(db, profileId, {
      category: "Essentials",
      subcategory: "Rent",
      amounts: [2000],
    }),
    seedBudgetItem(db, profileId, {
      category: "Essentials",
      subcategory: "Groceries",
      amounts: [600],
    }),
    seedBudgetItem(db, profileId, {
      category: "Lifestyle",
      subcategory: "Dining",
      amounts: [200],
    }),
  ];

  const goalId = seedSavingsGoal(db);
  seedSavingsGoalAllocation(db, goalId, profileId, {
    monthlyContribution: "500",
  });

  const perfAcctId = seedPerformanceAccount(db);

  const snapId = seedSnapshot(db, "2025-01-15", [
    { performanceAccountId: perfAcctId, amount: "100000", taxType: "preTax" },
  ]);

  return { personId, jobId, profileId, itemIds, goalId, perfAcctId, snapId };
}
