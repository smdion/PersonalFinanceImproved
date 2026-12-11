/**
 * T15 — build-engine-payload.ts had zero test coverage. This is the module
 * that turns raw DB rows into the engine's ProjectionInput; every retirement/
 * projection router endpoint depends on it. Covers the core wiring for
 * single- and two-person households: currentAge/retirementAge resolution,
 * startingBalances aggregation from the latest snapshot, contributionSpecs
 * construction (incl. per-person personId — see T24/H10), and
 * the IRS-limit caps' people.
 *
 * Not exhaustive of all 1197 lines (contribution-profile batching, bracket
 * rate estimation, and profile-switch salary logic — called out in the
 * review as the riskiest untested branches — still have no dedicated
 * coverage here; this locks in the base wiring only).
 */
import "../../../../routers/setup-mocks";
import {
  describe,
  it,
  expect,
  beforeAll,
  afterAll,
  afterEach,
  vi,
} from "vitest";
import {
  createTestCallerFor,
  seedPerson,
  seedJob,
  seedPerformanceAccount,
  seedRetirementProfile,
  seedRetirementProfilePerson,
  seedSnapshot,
} from "../../../../routers/setup";
import { buildEnginePayload } from "@/server/services/projection/engine-payload/build-engine-payload";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as sqliteSchema from "@/lib/db/schema-sqlite";
import type { Db } from "@/lib/db";
import { openingTotals } from "@/lib/pure/accounts/opening-totals";
import { pastTypedBudgetNote } from "@/lib/config/display-labels";

// The test reads the database handles only, so it needs no routers.
const createTestCaller = createTestCallerFor({});

async function getSchema() {
  return await import("@/lib/db/schema");
}

async function markPrimary(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
) {
  const schema = await getSchema();
  const { eq } = await import("drizzle-orm");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  (db as any)
    .update(schema.people)
    .set({ isPrimaryUser: true })
    .where(eq(schema.people.id, personId))
    .run();
}

async function insertBudgetProfile(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  name: string,
) {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  return (db as any)
    .insert(schema.budgetProfiles)
    .values({ name, isActive: true, columnLabels: ["Standard"] })
    .returning({ id: schema.budgetProfiles.id })
    .get().id as number;
}

async function insertBudgetItem(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  profileId: number,
  category: string,
  subcategory: string,
  amounts: number[],
) {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  (db as any)
    .insert(schema.budgetItems)
    .values({ profileId, category, subcategory, amounts })
    .run();
}

async function seedRetirementSettings(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
  overrides: Record<string, unknown> = {},
) {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  (db as any)
    .insert(schema.retirementSettings)
    .values({
      personId,
      retirementAge: 65,
      endAge: 95,
      returnAfterRetirement: "0.04",
      annualInflation: "0.03",
      withdrawalRate: "0.04",
      socialSecurityMonthly: "2500",
      ssStartAge: 67,
      filingStatus: "MFJ",
      ...overrides,
    })
    .run();
}

/** Seeds a raw contribution account (no value of its own) and returns its
 * id — pair with seedContributionProfileFor to give it a value. */
async function seedContributionAccount(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
  jobId: number | null,
  perfAccountId: number,
  overrides: Record<string, unknown> = {},
): Promise<number> {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  const acct = (db as any)
    .insert(schema.contributionAccounts)
    .values({
      personId,
      jobId,
      accountType: "401k",
      parentCategory: "Retirement",
      taxTreatment: "pre_tax",
      employerMatchType: "percent_of_contrib",
      employerMatchValue: "0.50",
      employerMaxMatchPct: "0.06",
      isActive: true,
      performanceAccountId: perfAccountId,
      ...overrides,
    })
    .returning({ id: schema.contributionAccounts.id })
    .get();
  return acct.id;
}

/** Seeds a Contribution Profile giving each of the given account ids a
 * percent_of_salary value of 0.10 — accounts carry no value of their own. */
async function seedContributionProfileForAccounts(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  accountIds: number[],
): Promise<number> {
  const schema = await getSchema();
  const contributionAccounts: Record<string, unknown> = {};
  for (const id of accountIds) {
    contributionAccounts[String(id)] = {
      contributionValue: "0.10",
      contributionMethod: "percent_of_salary",
    };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  const profile = (db as any)
    .insert(schema.contributionProfiles)
    .values({
      name: "Test Contrib Profile",
      contributionActiveFields: { contributionAccounts },
    })
    .returning({ id: schema.contributionProfiles.id })
    .get();
  return profile.id;
}

describe("buildEnginePayload — single-person household", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let personId: number;
  let contributionProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;

    personId = await seedPerson(db, "Alex", "1985-06-15");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    const jobId = seedJob(db, personId, { annualSalary: "150000" });

    const profileId = await insertBudgetProfile(db, "Main Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [3000]);

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "250000", taxType: "preTax" },
    ]);
    const contribAcctId = await seedContributionAccount(
      db,
      personId,
      jobId,
      perfAcctId,
    );
    contributionProfileId = await seedContributionProfileForAccounts(db, [
      contribAcctId,
    ]);
  });

  afterAll(() => cleanup());

  it("resolves currentAge and retirementAge from settings", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });

    // Age is derived from dateOfBirth at fetch time — assert it's in the
    // right ballpark rather than hardcoding an exact age that drifts with
    // "today"'s date.
    expect(payload!.age).toBeGreaterThanOrEqual(39);
    expect(payload!.age).toBeLessThanOrEqual(41);
    expect(payload!.planRetirementAge).toBe(65);
    expect(payload!.hasMultiplePeople).toBe(false);
    expect(payload!.baseEngineInput.salaryGrowthRateByPerson).toBeUndefined();
  });

  it("a retirement-age what-if moves the whole timeline, not just the year", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const base = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });
    const later = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
      retirementAgeDelta: 2,
    });
    expect(later!.baseEngineInput.retirementYear).toBe(
      base!.baseEngineInput.retirementYear + 2,
    );
    expect(later!.planRetirementAge).toBe(base!.planRetirementAge + 2);
    // The saved settings are untouched.
    expect(later!.settings.retirementAge).toBe(base!.settings.retirementAge);
  });

  it("aggregates starting balances from the latest snapshot", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });

    expect(payload!.portfolioTotal).toBe(250000);
    expect(
      openingTotals(payload!.baseEngineInput.individualAccounts).balances
        .preTax,
    ).toBe(250000);
  });

  it("builds a contribution spec with the seeded personId", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });

    expect(payload!.contributionSpecs.length).toBeGreaterThan(0);
    expect(payload!.contributionSpecs[0]?.personId).toBe(personId);
    expect(payload!.contributionSpecs[0]?.category).toBe("401k");
  });
});

describe("buildEnginePayload — two-person household (H10/T24 wiring)", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let personAId: number;
  let personBId: number;
  let contributionProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;

    // Person A: age ~40. Person B: age ~61 (catch-up eligible territory).
    personAId = await seedPerson(db, "Alex", "1985-01-01");
    personBId = await seedPerson(db, "Sam", "1964-01-01");
    await markPrimary(db, personAId);
    await seedRetirementSettings(db, personAId);
    await seedRetirementSettings(db, personBId);

    const jobAId = seedJob(db, personAId, { annualSalary: "150000" });
    const jobBId = seedJob(db, personBId, { annualSalary: "120000" });

    const profileId = await insertBudgetProfile(db, "Main Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [3000]);

    const perfAcctA = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personAId,
      accountLabel: "401k A",
    });
    const perfAcctB = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personBId,
      accountLabel: "401k B",
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctA, amount: "250000", taxType: "preTax" },
      { performanceAccountId: perfAcctB, amount: "400000", taxType: "preTax" },
    ]);
    const contribAcctA = await seedContributionAccount(
      db,
      personAId,
      jobAId,
      perfAcctA,
    );
    const contribAcctB = await seedContributionAccount(
      db,
      personBId,
      jobBId,
      perfAcctB,
    );
    contributionProfileId = await seedContributionProfileForAccounts(db, [
      contribAcctA,
      contribAcctB,
    ]);
  });

  afterAll(() => cleanup());

  it("marks hasMultiplePeople and includes both people in perPersonSettings", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });

    expect(payload!.hasMultiplePeople).toBe(true);
    expect(payload!.perPersonSettings.length).toBe(2);
    // The plan runs from each person's own dates, never their average.
    const own = payload!.perPersonSettings.map(
      (p) => p.birthYear + p.retirementAge,
    );
    expect(payload!.baseEngineInput.retirementYear).toBe(Math.max(...own));
    // Each person's own raise rate reaches the engine.
    expect(payload!.baseEngineInput.salaryGrowthRateByPerson).toEqual(
      Object.fromEntries(
        payload!.perPersonSettings.map((p) => [
          p.personId,
          Number(p.salaryAnnualIncrease),
        ]),
      ),
    );
  });

  it("sends both people's birth years for the IRS-limit caps (H10)", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });

    const people = payload!.baseEngineInput.irsLimitCaps.people;
    expect(people.length).toBe(2);
    expect(people.every((p) => p.birthYear !== null)).toBe(true);
    expect(people.map((p) => p.id).sort()).toEqual(
      [personAId, personBId].sort(),
    );
  });

  it("builds one contribution spec per person, each tagged with its own personId", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });

    const specPersonIds = payload!.contributionSpecs
      .map((s) => s.personId)
      .sort();
    expect(specPersonIds).toEqual([personAId, personBId].sort());
  });

  it("aggregates starting balances across both people", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });

    expect(payload!.portfolioTotal).toBe(650000);
  });
});

// ---------------------------------------------------------------------------
// irmaa_brackets is now wired into the engine payload.
// The table + its Settings editor were previously live but no engine path
// read them; distributionTaxRates had no irmaaBrackets field, and
// decumulation-year.ts passed literal `undefined` to growIrmaaBrackets.
// These lock in that (a) the seeded rows now reach the payload, and
// (b) an admin edit to a row moves the resolved value.
// ---------------------------------------------------------------------------
describe("buildEnginePayload — irmaa_brackets wiring (R43)", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const personId = await seedPerson(db, "Sam", "1980-01-10");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId, { filingStatus: "Single" });
  });

  afterAll(() => cleanup());

  it("surfaces the seeded irmaa_brackets rows on distributionTaxRates", async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    const irmaa = payload!.distributionTaxRates.irmaaBrackets;
    expect(irmaa).toBeDefined();
    // Seed Single tier 1 threshold (CMS 2027, the newest stored year).
    expect(irmaa!.Single?.[0]?.magiThreshold).toBe(112000);
  });

  it("an admin edit to an irmaa_brackets row moves the resolved value", async () => {
    const schema = await getSchema();
    const { and, eq } = await import("drizzle-orm");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
    const rawDb = db as any;
    const years = (
      rawDb
        .select({ y: schema.irmaaBrackets.taxYear })
        .from(schema.irmaaBrackets)
        .all() as { y: number }[]
    ).map((r) => r.y);
    const latestYear = Math.max(...years);
    rawDb
      .update(schema.irmaaBrackets)
      .set({
        brackets: [
          { magiThreshold: 999000, annualSurcharge: 4321 },
          { magiThreshold: 1000000, annualSurcharge: 5432 },
        ],
      })
      .where(
        and(
          eq(schema.irmaaBrackets.taxYear, latestYear),
          eq(schema.irmaaBrackets.filingStatus, "Single"),
        ),
      )
      .run();

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    const irmaa = payload!.distributionTaxRates.irmaaBrackets;
    expect(irmaa!.Single?.[0]?.magiThreshold).toBe(999000);
    expect(irmaa!.Single?.[0]?.annualSurcharge).toBe(4321);
  });
});

// ---------------------------------------------------------------------------
// retirement_profiles.tax_params_year pins the resolved year.
// NULL (default) => newest enacted, byte-identical to before this field
// existed. A non-null value re-prices the projection under that year's
// reference data.
// ---------------------------------------------------------------------------
describe("buildEnginePayload — tax_params_year profile pin (R43)", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const schema = await getSchema();
    const personId = await seedPerson(db, "Jo", "1975-03-03");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId, { filingStatus: "MFJ" });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    profileId = (db as any)
      .insert(schema.retirementProfiles)
      .values({ name: "Current Plan" })
      .returning({ id: schema.retirementProfiles.id })
      .get().id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).update(schema.retirementSettings).set({ profileId }).run();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .insert(schema.retirementProfilePeople)
      .values({ profileId, personId, retirementAge: 65, endAge: 95 })
      .run();
  });

  afterAll(() => cleanup());

  it("NULL pin => resolved year is the newest seeded year (2027)", async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    expect(payload!.distributionTaxRates.taxDataYear).toBe(2027);
    expect(payload!.distributionTaxRates.standardDeduction).toBe(33200);
  });

  it("pinning the active profile to 2025 re-prices under 2025 data", async () => {
    const schema = await getSchema();
    const { eq } = await import("drizzle-orm");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfiles)
      .set({ taxParamsYear: 2025 })
      .where(eq(schema.retirementProfiles.id, profileId))
      .run();

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    expect(payload!.distributionTaxRates.taxDataYear).toBe(2025);
    // 2025 MFJ standard deduction is 31500 (OBBBA); 2027 is 33200.
    expect(payload!.distributionTaxRates.standardDeduction).toBe(31500);
  });

  it("each tax table carries its own year (pinned 2025; the seed has every 2025 table)", async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    const r = payload!.distributionTaxRates;
    expect(r.taxBracketsYear).toBe(2025);
    expect(r.ltcgBracketsYear).toBe(2025);
    // 2025's own IRMAA and poverty tables (the fallback to the oldest
    // complete year is covered in tests/pure/tax/resolve-tax-params.test.ts).
    expect(r.irmaaBracketsYear).toBe(2025);
    expect(r.fplYear).toBe(2025);
    expect(r.irmaaBrackets).toBeDefined();
    expect(r.fplByHousehold).toBeDefined();
  });

  // resolveTaxParams's candidateYears() is
  // sourced from contribution_limits ALONE (not the union of all five
  // reference tables) specifically so a year like this — tax_brackets
  // seeded, contribution_limits not — is never selectable at all, pinned
  // or not. Pinning taxParamsYear to 2030 here degrades via "nearest" to
  // the newest year that DOES have complete data (2027), never throws.
  // requireLimit() still throws for a genuinely incomplete resolved year
  // (see the contribution-limits-completeness coverage in
  // tests/pure/tax/resolve-tax-params.test.ts) — that's the case this test used to
  // exercise before the fix, but candidateYears() now makes that case
  // unreachable through normal resolution, closing the outage vector
  // where an admin seeding one table early could 500 every household's
  // projections.
  it("pinning a year with brackets but no contribution_limits row degrades to nearest, never throws (F2-4 hard case)", async () => {
    const schema = await getSchema();
    const { eq } = await import("drizzle-orm");
    // A year with tax_brackets seeded but deliberately NO
    // contribution_limits row — the drift-window scenario, taken to its
    // extreme (zero limits rows for the resolved year, not just a partial
    // set).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .insert(schema.taxBrackets)
      .values({
        taxYear: 2030,
        filingStatus: "MFJ",
        w4Checkbox: false,
        brackets: [{ threshold: 0, baseWithholding: 0, rate: 0.1 }],
      })
      .run();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfiles)
      .set({ taxParamsYear: 2030 })
      .where(eq(schema.retirementProfiles.id, profileId))
      .run();

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    expect(payload!.distributionTaxRates.taxDataYear).toBe(2027);
    expect(payload!.distributionTaxRates.standardDeduction).toBe(33200);

    // Clean up so later tests in this describe block aren't affected by
    // vitest's shared beforeAll DB (none currently follow, but be defensive).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfiles)
      .set({ taxParamsYear: null })
      .where(eq(schema.retirementProfiles.id, profileId))
      .run();
  });
});

describe("buildEnginePayload — no withholding tables at all", () => {
  it("refuses to project rather than tax every withdrawal at a flat default", async () => {
    const ctx = await createTestCaller();
    try {
      const schema = await getSchema();
      const personId = await seedPerson(ctx.db, "Jo", "1975-03-03");
      await markPrimary(ctx.db, personId);
      await seedRetirementSettings(ctx.db, personId, { filingStatus: "MFJ" });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (ctx.db as any).delete(schema.taxBrackets).run();
      const data = await fetchRetirementData(ctx.rawDb, {});
      await expect(
        buildEnginePayload(ctx.rawDb, data, { asOf: new Date() }),
      ).rejects.toThrow(/withholding/);
    } finally {
      ctx.cleanup();
    }
  });
});

// socialSecurityPia is opt-in. A single-person household with PIA set
// routes through the SCALAR socialSecurityAnnual field, NOT
// socialSecurityEntries — populating entries for a single-person
// household would be wrong: socialSecurityEntries is also the engine's
// ONLY source for per-person RMD tracking (rmdStartAgeByPerson in
// projection-year-handlers/context.ts), so populating it for a
// single-person household silently changes RMD behavior (and net worth)
// as a side effect of an SS-only feature. See the long comment on
// socialSecurityEntries in build-engine-payload.ts.
describe("buildEnginePayload — socialSecurityPia (opt-in, step 5)", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let personId: number;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const schema = await getSchema();

    // Born 1963 -> FRA 67y0m (1960+ band), matching
    // tests/pure/retirement/social-security.test.ts's own fixture so the
    // expected multiplier is the same well-known value.
    personId = await seedPerson(db, "Pat", "1963-04-10");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId, {
      socialSecurityMonthly: "3000",
      ssStartAge: 62, // 60 months early at FRA 67 -> 0.70 multiplier
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    profileId = (db as any)
      .insert(schema.retirementProfiles)
      .values({ name: "Current Plan" })
      .returning({ id: schema.retirementProfiles.id })
      .get().id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).update(schema.retirementSettings).set({ profileId }).run();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .insert(schema.retirementProfilePeople)
      .values({
        profileId,
        personId,
        retirementAge: 65,
        endAge: 95,
        socialSecurityMonthly: "3000",
        ssStartAge: 62,
        // No socialSecurityPia yet — set per-test below where needed.
      })
      .run();
  });

  afterAll(() => cleanup());

  // Reset both rows to their known-clean baseline after every test,
  // regardless of pass/fail — a test that seeds a divergent ssStartAge (or
  // fails partway through) must never leak state into the next test in
  // this block.
  afterEach(async () => {
    const schema = await getSchema();
    const { eq } = await import("drizzle-orm");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfilePeople)
      .set({ ssStartAge: 62, socialSecurityPia: null })
      .where(eq(schema.retirementProfilePeople.personId, personId))
      .run();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementSettings)
      .set({ ssStartAge: 62 })
      .where(eq(schema.retirementSettings.personId, personId))
      .run();
  });

  async function setPia(value: string | null) {
    const schema = await getSchema();
    const { eq } = await import("drizzle-orm");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfilePeople)
      .set({ socialSecurityPia: value })
      .where(eq(schema.retirementProfilePeople.personId, personId))
      .run();
  }

  it("without PIA set, a single-person household stays on the scalar path (no socialSecurityEntries)", async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    expect(payload!.baseEngineInput.socialSecurityEntries).toBeUndefined();
    expect(payload!.baseEngineInput.socialSecurityAnnual).toBe(36000);
    expect(payload!.baseEngineInput.ssStartAge).toBe(62);
  });

  it("with PIA set, a single-person household stays on the scalar path with the claiming-age-adjusted amount — socialSecurityEntries is still undefined", async () => {
    await setPia("4000"); // PIA $4000/mo = $48000/yr at FRA

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    // The load-bearing regression check: entries must NOT be populated for
    // a single-person household just because PIA is set.
    expect(payload!.baseEngineInput.socialSecurityEntries).toBeUndefined();
    // FRA 67, claiming at 62 (60 months early) -> 0.70 multiplier (SSA's
    // own published table, same golden value tests/config/
    // social-security.test.ts checks against directly).
    expect(payload!.baseEngineInput.socialSecurityAnnual).toBeCloseTo(
      48000 * 0.7,
      2,
    );
    expect(payload!.baseEngineInput.ssStartAge).toBe(62);

    await setPia(null);
  });

  it("an empty-string PIA (blank form field) is treated as not-opted-in, not NaN", async () => {
    await setPia("");

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    expect(payload!.baseEngineInput.socialSecurityAnnual).toBe(36000);
    expect(Number.isNaN(payload!.baseEngineInput.socialSecurityAnnual)).toBe(
      false,
    );

    await setPia(null);
  });

  it('a "0" PIA is treated as not-opted-in, not a $0 benefit', async () => {
    await setPia("0");

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    // Falls back to the flat socialSecurityMonthly (36000), NOT 0.
    expect(payload!.baseEngineInput.socialSecurityAnnual).toBe(36000);

    await setPia(null);
  });

  // Permanent regression test: an earlier version of this fix computed
  // the PIA-adjusted amount using
  // retirement_profile_people.ss_start_age (the live value the "SS Start
  // Age" UI control actually writes — upsertHouseholdFields writes ONLY
  // that table) but emitted the separate, staler retirement_settings.ss_
  // start_age as the projection's actual ssStartAge — so the engine could
  // pay a benefit adjusted for one claiming age starting at a different
  // one. This test deliberately seeds the two tables with DIFFERENT
  // ss_start_age values (the earlier tests in this block seed them
  // identically, which is exactly what let the bug through unnoticed).
  it("uses retirement_profile_people's ssStartAge for BOTH the PIA adjustment and the emitted ssStartAge, not a stale retirement_settings value", async () => {
    const schema = await getSchema();
    const { eq } = await import("drizzle-orm");
    // Simulate a household whose retirement_settings row is stale (never
    // updated after the profile-people table became the live source) —
    // retirement_settings still says 67, but retirement_profile_people
    // (what the UI actually edited) says 70.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementSettings)
      .set({ ssStartAge: 67 })
      .where(eq(schema.retirementSettings.personId, personId))
      .run();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfilePeople)
      .set({ ssStartAge: 70, socialSecurityPia: "4000" })
      .where(eq(schema.retirementProfilePeople.personId, personId))
      .run();

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    // The emitted ssStartAge must be 70 (the live, per-person value) —
    // NOT 67 (the stale retirement_settings value) — and the amount must
    // be adjusted for claiming at 70 (delayed credits), not for 67.
    expect(payload!.baseEngineInput.ssStartAge).toBe(70);
    // FRA 67, claiming at 70 (36 months delayed) -> 1.24 multiplier (SSA's
    // own published table).
    expect(payload!.baseEngineInput.socialSecurityAnnual).toBeCloseTo(
      48000 * 1.24,
      2,
    );
    // afterEach resets both tables' ssStartAge to 62 and clears PIA.
  });
});

describe("buildEnginePayload — socialSecurityPia, two-person household", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let personAId: number;
  let personBId: number;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const schema = await getSchema();

    personAId = await seedPerson(db, "Alex", "1963-04-10"); // FRA 67
    personBId = await seedPerson(db, "Sam", "1965-09-20"); // FRA 67
    await markPrimary(db, personAId);
    await seedRetirementSettings(db, personAId, {
      socialSecurityMonthly: "3000",
    });
    await seedRetirementSettings(db, personBId, {
      socialSecurityMonthly: "1800",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    profileId = (db as any)
      .insert(schema.retirementProfiles)
      .values({ name: "Current Plan" })
      .returning({ id: schema.retirementProfiles.id })
      .get().id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).update(schema.retirementSettings).set({ profileId }).run();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .insert(schema.retirementProfilePeople)
      .values([
        {
          profileId,
          personId: personAId,
          retirementAge: 65,
          endAge: 95,
          socialSecurityMonthly: "3000",
          ssStartAge: 62, // 60 months early at FRA 67 -> 0.70
          socialSecurityPia: "4000", // opted in
        },
        {
          profileId,
          personId: personBId,
          retirementAge: 65,
          endAge: 95,
          socialSecurityMonthly: "1800",
          ssStartAge: 67, // exactly at FRA -> 1.0, no PIA set
        },
      ])
      .run();
  });

  afterAll(() => cleanup());

  it("multi-person households already populated entries before this feature — that's unaffected by PIA either way", async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    const entries = payload!.baseEngineInput.socialSecurityEntries;
    expect(entries).toHaveLength(2);
  });

  it("the PIA person gets their own claiming-age-adjusted benefit (spousal doesn't beat it — the other has no PIA)", async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    const alex = payload!.baseEngineInput.socialSecurityEntries!.find(
      (e) => e.personId === personAId,
    )!;
    // Alex: PIA $4000/mo = $48000/yr, claiming at 62 (60mo early, FRA 67) ->
    // 0.70 own benefit. Sam has NO PIA, so there's no spouse's PIA to take
    // 50% of — spousal is skipped, Alex keeps their own.
    expect(alex.annualAmount).toBeCloseTo(48000 * 0.7, 2);
  });

  it("the non-PIA spouse gets the GREATER of their flat benefit or 50% of the PIA spouse's PIA (MFJ + 2 people)", async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });

    const sam = payload!.baseEngineInput.socialSecurityEntries!.find(
      (e) => e.personId === personBId,
    )!;
    // Sam's own: flat $1800/mo = $21600/yr. Spousal: Alex's PIA is
    // $48000/yr; Alex (the worker) files at 62, i.e. before Sam claims at
    // 67, so spousal is available. Sam claims at 67 = Sam's OWN FRA (born
    // 1965 -> FRA 67), so no spousal reduction -> 50% * 48000 * 1.0 =
    // $24000. max(21600, 24000) = 24000, Sam is bumped to the spousal amount.
    expect(sam.annualAmount).toBeCloseTo(24000, 2);
  });

  it("pays the spousal top-up from the worker's filing year, not before", async () => {
    const schema = await getSchema();
    const { eq } = await import("drizzle-orm");
    // Push Alex (the PIA worker) out to claim at 70, while Sam still claims
    // at 67: SSA pays no spousal benefit until the worker files (42 USC
    // 402(b)(1)), so Sam keeps their own flat $21600 until 2033 (Alex, born
    // 1963, at 70), then 50% × $48000 = $24000 (Sam is past FRA then).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfilePeople)
      .set({ ssStartAge: 70 })
      .where(eq(schema.retirementProfilePeople.personId, personAId))
      .run();

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    const sam = payload!.baseEngineInput.socialSecurityEntries!.find(
      (e) => e.personId === personBId,
    )!;
    expect(sam.annualAmount).toBe(21600);
    // From April 2033, Alex's birth month.
    expect(sam.fromSpouseFiling).toEqual({
      year: 2033,
      month: 4,
      annualAmount: 24000,
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementProfilePeople)
      .set({ ssStartAge: 62 })
      .where(eq(schema.retirementProfilePeople.personId, personAId))
      .run();
  });

  it("does NOT apply spousal math when the household files Single (not married)", async () => {
    const schema = await getSchema();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementSettings)
      .set({ filingStatus: "Single" })
      .run();

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    const sam = payload!.baseEngineInput.socialSecurityEntries!.find(
      (e) => e.personId === personBId,
    )!;
    // Single filing -> not treated as spouses -> Sam keeps their own flat
    // $21600, no spousal bump.
    expect(sam.annualAmount).toBe(21600);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementSettings)
      .set({ filingStatus: "MFJ" })
      .run();
  });
});

describe("buildEnginePayload — spousal 'worker has filed' gate, mismatched birth years", () => {
  // Regression coverage: an earlier version of the "worker has filed"
  // gate compared claiming AGES (`other.ssStartAge <= ps.ssStartAge`), but the
  // engine pays each person at their OWN age, so two spouses who reach
  // their claiming age in different CALENDAR YEARS need the comparison
  // done in calendar years (`birthYear + startAge`), not ages. Both people
  // here share FRA 67 (1960 is the "1960+" band boundary, same as 1990) so
  // the spousal reduction SCHEDULE is identical for both — isolating the
  // filed-gate itself as the only variable.
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;

  afterAll(() => cleanup());

  it("uses calendar years, not ages: an older worker who already filed decades earlier still triggers a younger spouse's top-up", async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const schema = await getSchema();

    // Older worker: born 1960, PIA $48000/yr, claims at 65 -> files in
    // calendar year 2025.
    const workerId = await seedPerson(db, "Worker", "1960-01-15");
    // Younger spouse: born 1990, no PIA (flat $1200/mo), claims at 62 ->
    // files in calendar year 2052 -- decades after the worker already
    // filed, so the top-up must apply.
    const spouseId = await seedPerson(db, "Spouse", "1990-06-20");
    await markPrimary(db, workerId);
    await seedRetirementSettings(db, workerId, {
      socialSecurityMonthly: "0",
    });
    await seedRetirementSettings(db, spouseId, {
      socialSecurityMonthly: "1200",
    });

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const profileId = (db as any)
      .insert(schema.retirementProfiles)
      .values({ name: "Current Plan" })
      .returning({ id: schema.retirementProfiles.id })
      .get().id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any).update(schema.retirementSettings).set({ profileId }).run();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .insert(schema.retirementProfilePeople)
      .values([
        {
          profileId,
          personId: workerId,
          retirementAge: 65,
          endAge: 95,
          socialSecurityMonthly: "0",
          ssStartAge: 65, // ages alone: 65 <= 62 is false (old buggy gate)
          socialSecurityPia: "4000", // $48000/yr
        },
        {
          profileId,
          personId: spouseId,
          retirementAge: 62,
          endAge: 95,
          socialSecurityMonthly: "1200",
          ssStartAge: 62, // FRA 67, 60mo early -> spousal multiplier 0.65
        },
      ])
      .run();

    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, { asOf: new Date() });
    const spouse = payload!.baseEngineInput.socialSecurityEntries!.find(
      (e) => e.personId === spouseId,
    )!;

    // Spouse's own: flat $1200/mo = $14400/yr. Spousal: 50% * $48000 *
    // 0.65 (spousal reduction at 62, FRA 67) = $15600. max(14400, 15600)
    // = 15600 -- the bump only happens if the filed gate correctly reads
    // this as "the worker filed in 2025, decades before the spouse claims
    // in 2052." The old age-only gate (65 <= 62) would wrongly withhold
    // it and leave this at 14400.
    expect(spouse.annualAmount).toBeCloseTo(15600, 2);
  });
});

describe("buildEnginePayload — an employer match saved below 0", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let contributionProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const personId = await seedPerson(db, "Alex", "1985-06-15");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    const jobId = seedJob(db, personId, { annualSalary: "150000" });
    const profileId = await insertBudgetProfile(db, "Main Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [3000]);
    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "250000", taxType: "preTax" },
    ]);
    const contribAcctId = await seedContributionAccount(
      db,
      personId,
      jobId,
      perfAcctId,
      { employerMatchType: "dollar_match", employerMatchValue: "-1500" },
    );
    contributionProfileId = await seedContributionProfileForAccounts(db, [
      contribAcctId,
    ]);
  });

  afterAll(() => cleanup());

  it("reads it as no match, and names the account in the setup notes", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });
    expect(payload!.employerMatchByCategory["401k"]).toBe(0);
    const notes = (payload!.baseEngineInput.inputWarnings ?? []).filter((w) =>
      w.includes("is below 0, which no employer pays"),
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatch(
      /^Alex .*'s employer match in the Contribution Profile "Test Contrib Profile"/,
    );
  });
});

describe("buildEnginePayload — job dates bound the years worked", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let personAId: number;
  let personBId: number;
  let contributionProfileId: number;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-28T12:00:00"));
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    personAId = await seedPerson(db, "Alex", "1980-01-01");
    personBId = await seedPerson(db, "Sam", "1990-01-01");
    await markPrimary(db, personAId);
    await seedRetirementSettings(db, personAId);
    await seedRetirementSettings(db, personBId);
    // Alex's job ends in 2030; Sam has no job now and starts one in 2028.
    const jobAId = seedJob(db, personAId, {
      annualSalary: "150000",
      startDate: "2015-01-01",
      endDate: "2030-06-30",
    });
    const jobBId = seedJob(db, personBId, {
      annualSalary: "90000",
      startDate: "2028-03-01",
    });
    const perfA = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personAId,
      accountLabel: "401k A",
    });
    const perfB = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personBId,
      accountLabel: "401k B",
    });
    seedSnapshot(db, "2026-06-15", [
      { performanceAccountId: perfA, amount: "250000", taxType: "preTax" },
    ]);
    contributionProfileId = await seedContributionProfileForAccounts(db, [
      await seedContributionAccount(db, personAId, jobAId, perfA),
      await seedContributionAccount(db, personBId, jobBId, perfB),
    ]);
  });

  afterAll(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("follows a job that ends later and one not started yet, with their years", async () => {
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = (await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    }))!;
    const bei = payload.baseEngineInput;
    expect(bei.workingYearsByPerson).toEqual({
      [personAId]: { start: null, end: 2030 },
      [personBId]: { start: 2028, end: null },
    });
    // Sam's job, salary and 401(k) are in the projection from the start.
    expect(
      Object.keys(bei.salaryByPerson ?? {})
        .map(Number)
        .sort(),
    ).toEqual([personAId, personBId].sort());
    // Two earners: each one's salary is their own, none the household's.
    expect(bei.salaryPersonId).toBeUndefined();
    expect(payload.contributionSpecs.map((s) => s.personId).sort()).toEqual(
      [personAId, personBId].sort(),
    );
  });
});

describe("buildEnginePayload — the one earner isn't the primary person", () => {
  let appDb: Db;
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let contributionProfileId: number;
  let spouseId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    appDb = ctx.rawDb;
    db = ctx.db;
    cleanup = ctx.cleanup;
    const primary = await seedPerson(ctx.db, "Primary", "1985-01-01");
    spouseId = await seedPerson(ctx.db, "Spouse", "1986-01-01");
    await markPrimary(db, primary);
    await seedRetirementSettings(db, primary);
    await seedRetirementSettings(db, spouseId);
    // Each raise rate lives on the person's row in the profile.
    const profileId = await seedRetirementProfile(db);
    await seedRetirementProfilePerson(db, profileId, primary, {
      salaryAnnualIncrease: "0",
    });
    await seedRetirementProfilePerson(db, profileId, spouseId, {
      salaryAnnualIncrease: "0.05",
    });
    const job = seedJob(ctx.db, spouseId, { annualSalary: "100000" });
    const budget = await insertBudgetProfile(db, "Main Budget");
    await insertBudgetItem(db, budget, "Essentials", "Rent", [3000]);
    const perf = seedPerformanceAccount(ctx.db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: spouseId,
      accountLabel: "401k",
    });
    seedSnapshot(ctx.db, "2025-06-15", [
      { performanceAccountId: perf, amount: "250000", taxType: "preTax" },
    ]);
    const account = await seedContributionAccount(db, spouseId, job, perf);
    contributionProfileId = await seedContributionProfileForAccounts(db, [
      account,
    ]);
  });

  afterAll(() => cleanup());

  it("grows that pay at the earner's own raise, and keeps their overrides", async () => {
    const schema = await getSchema();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
    (db as any)
      .insert(schema.retirementSalaryOverrides)
      .values({
        personId: spouseId,
        projectionYear: 2040,
        overrideSalary: "150000",
      })
      .run();
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });
    expect(payload!.hasMultiplePeople).toBe(false);
    expect(payload!.baseEngineInput.salaryGrowthRate).toBe(0.05);
    expect(payload!.baseEngineInput.salaryOverrides).toEqual([
      expect.objectContaining({ year: 2040, value: 150000 }),
    ]);
  });
});

describe("each retirement profile stands alone", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const schema = await getSchema();
    const personId = await seedPerson(db, "Jo", "1975-03-03");
    await markPrimary(db, personId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyDb = db as any;
    const [active, other] = ["Active plan", "Other plan"].map(
      (name) =>
        anyDb
          .insert(schema.retirementProfiles)
          .values({ name })
          .returning({ id: schema.retirementProfiles.id })
          .get().id as number,
    );
    // Jo's only row with an age is in the OTHER profile.
    await seedRetirementSettings(db, personId, { retirementAge: 50 });
    anyDb.update(schema.retirementSettings).set({ profileId: other }).run();
    anyDb
      .insert(schema.appSettings)
      .values({ key: "active_retirement_profile_id", value: active })
      .run();
  });

  afterAll(() => cleanup());

  it("the planned retirement year never comes from another profile's row", async () => {
    const { householdRetirementYear } =
      await import("@/server/services/profiles/retirement-year");
    expect(await householdRetirementYear(appDb, new Date())).toBeNull();
  });
});

describe("the planned retirement year reads each age as the engine does", () => {
  let appDb: Db;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    const db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const schema = await getSchema();
    const alex = await seedPerson(db, "Alex", "1980-01-01");
    await markPrimary(db, alex);
    const sam = await seedPerson(db, "Sam", "1990-01-01");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyDb = db as any;
    const profileId = anyDb
      .insert(schema.retirementProfiles)
      .values({ name: "Plan" })
      .returning({ id: schema.retirementProfiles.id })
      .get().id as number;
    await seedRetirementSettings(db, alex, { profileId, retirementAge: 60 });
    // Sam has a settings row but no per-person row: the engine reads the
    // household row's age (60) for Sam, not Sam's own row's 40.
    await seedRetirementSettings(db, sam, { profileId, retirementAge: 40 });
    anyDb
      .insert(schema.retirementProfilePeople)
      .values({ profileId, personId: alex, retirementAge: 62, endAge: 95 })
      .run();
  });

  afterAll(() => cleanup());

  it("a person with no per-person row is planned at the household age", async () => {
    const { householdRetirementYear } =
      await import("@/server/services/profiles/retirement-year");
    expect(await householdRetirementYear(appDb, new Date())).toBe(1990 + 60);
  });
});

describe("buildEnginePayload — a snapshot row linked to no account", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let snapshotId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    const personId = await seedPerson(db, "Alex", "1985-06-15");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId, { annualSalary: "150000" });
    const budgetId = await insertBudgetProfile(db, "Main Budget");
    await insertBudgetItem(db, budgetId, "Essentials", "Rent", [3000]);
    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personId,
    });
    snapshotId = seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "250000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  const noteOf = async () => {
    const data = await fetchRetirementData(appDb, {});
    const payload = await buildEnginePayload(appDb, data, {
      asOf: new Date(),
    });
    return (payload!.baseEngineInput.inputWarnings ?? []).filter((w) =>
      w.includes("isn't linked to an account"),
    );
  };

  it("puts the unlinked-row note in the projection's input warnings, and none while every row is linked", async () => {
    expect(await noteOf()).toEqual([]);
    const schema = await getSchema();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
    (db as any)
      .insert(schema.portfolioAccounts)
      .values({
        snapshotId,
        performanceAccountId: null,
        amount: "1000",
        taxType: "preTax",
        institution: "Fidelity",
        accountType: "401k",
        ownerPersonId: null,
      })
      .run();
    expect(await noteOf()).toEqual([
      expect.stringMatching(/^1 snapshot row isn't linked to an account/),
    ]);
    // The note is marked as one describing the accounts (Simple leaves it out).
    const data = await fetchRetirementData(appDb, {});
    const input = (await buildEnginePayload(appDb, data, { asOf: new Date() }))!
      .baseEngineInput;
    expect(
      (input.accountNoteAt ?? []).map((i) => input.inputWarnings![i]),
    ).toEqual(await noteOf());
  });
});

describe("buildEnginePayload — a budget figure typed before the projection's first year", () => {
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let appDb: Db;
  let cleanup: () => void;
  let personId: number;
  let activeProfileId: number;
  let contributionProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    db = ctx.db;
    appDb = ctx.rawDb;
    cleanup = ctx.cleanup;
    personId = await seedPerson(db, "Alex", "1985-06-15");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    const schema = await getSchema();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    activeProfileId = (db as any)
      .insert(schema.retirementProfiles)
      .values({ name: "Current Plan" })
      .returning({ id: schema.retirementProfiles.id })
      .get().id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (db as any)
      .update(schema.retirementSettings)
      .set({ profileId: activeProfileId })
      .run();
    const jobId = seedJob(db, personId, { annualSalary: "150000" });
    const profileId = await insertBudgetProfile(db, "Main Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [3000]);
    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "250000", taxType: "preTax" },
    ]);
    const contribAcctId = await seedContributionAccount(
      db,
      personId,
      jobId,
      perfAcctId,
    );
    contributionProfileId = await seedContributionProfileForAccounts(db, [
      contribAcctId,
    ]);
  });

  afterAll(() => cleanup());

  const warningsWith = async (years: number[]) => {
    const schema = await getSchema();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
    const rawDb = db as any;
    rawDb.delete(schema.retirementBudgetChanges).run();
    for (const projectionYear of years) {
      rawDb
        .insert(schema.retirementBudgetChanges)
        .values({
          profileId: activeProfileId,
          projectionYear,
          overrideMonthlyBudget: "4000",
        })
        .run();
    }
    const data = await fetchRetirementData(appDb, { contributionProfileId });
    const input = (await buildEnginePayload(appDb, data, { asOf: new Date() }))!
      .baseEngineInput;
    return { firstYear: input.asOfDate.getFullYear(), input };
  };

  it("names each such year in one note, and no year at or after the first", async () => {
    const { firstYear, input } = await warningsWith([2030, 2023, 2024, 2025]);
    // The snapshot's day is the projection's "as of", so its first year is 2025.
    expect(firstYear).toBe(2025);
    expect(input.inputWarnings).toContain(
      pastTypedBudgetNote([2023, 2024], 2025),
    );
    expect(
      (input.inputWarnings ?? []).filter((w) => w.includes("2030")),
    ).toEqual([]);
    // Every typed figure still reaches the engine; the note changes nothing it reads.
    expect(input.budgetOverrides.map((o) => o.year).sort()).toEqual([
      2023, 2024, 2025, 2030,
    ]);
  });

  it("adds no note when every typed figure is at or after the first year", async () => {
    const { input } = await warningsWith([2025, 2030]);
    expect(input.inputWarnings ?? []).not.toContainEqual(
      expect.stringContaining("before this projection starts"),
    );
  });
});
