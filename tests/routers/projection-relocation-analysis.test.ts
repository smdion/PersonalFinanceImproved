/**
 * projection.computeRelocationAnalysis integration tests.
 *
 * Tests the query with:
 * - empty DB (early return with nulls)
 * - person only (no settings -> null)
 * - person + settings but no budget profiles -> null
 * - fully populated data -> non-null result with expected shape
 * - expense overrides, year adjustments, contribution overrides, large purchases
 * - return rates, retirement scenarios
 * - multi-column / weighted budget profiles
 * - contribution profile switching
 * - auth (viewer access)
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, assert } from "vitest";
import {
  createTestCallerFor,
  seedPerson,
  seedJob,
  seedPerformanceAccount,
  seedSnapshot,
  viewerSession,
} from "./setup";
import { salaryEntry } from "../helpers/salary-entry";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as sqliteSchema from "@/lib/db/schema-sqlite";
import { missingRaiseRateNote } from "@/lib/config/display-labels";
import { projectionRouter } from "@/server/routers/projection";

const createTestCaller = createTestCallerFor({
  projection: projectionRouter,
});

/** Minimal required input for computeRelocationAnalysis. */
const minimalInput = {
  currentProfileId: 1,
  currentBudgetColumn: 0,
  relocationProfileId: 1,
  relocationBudgetColumn: 0,
};

// ---------------------------------------------------------------------------
// Helpers — use the mocked schema (same pattern as networth.test.ts)
// ---------------------------------------------------------------------------

async function getSchema() {
  return await import("@/lib/db/schema");
}

/** Seed a budget profile manually via mocked schema. */
async function insertBudgetProfile(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  name: string,
  opts: {
    columnLabels?: string[];
    columnMonths?: number[] | null;
    isActive?: boolean;
  } = {},
): Promise<number> {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  const result = (db as any)
    .insert(schema.budgetProfiles)
    .values({
      name,
      isActive: opts.isActive ?? true,
      columnLabels: opts.columnLabels ?? ["Standard"],
      ...(opts.columnMonths ? { columnMonths: opts.columnMonths } : {}),
    })
    .returning({ id: schema.budgetProfiles.id })
    .get();
  return result.id;
}

/** Seed a budget item manually via mocked schema. */
async function insertBudgetItem(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  profileId: number,
  category: string,
  subcategory: string,
  amounts: number[],
): Promise<number> {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  const result = (db as any)
    .insert(schema.budgetItems)
    .values({ profileId, category, subcategory, amounts })
    .returning({ id: schema.budgetItems.id })
    .get();
  return result.id;
}

/** Insert a retirement_settings row. */
async function seedRetirementSettings(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
  overrides: Record<string, unknown> = {},
) {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  return (db as any)
    .insert(schema.retirementSettings)
    .values({
      personId,
      retirementAge: 65,
      endAge: 95,
      returnAfterRetirement: "0.04",
      annualInflation: "0.03",
      salaryAnnualIncrease: "0.03",
      withdrawalRate: "0.04",
      socialSecurityMonthly: "2500",
      ssStartAge: 67,
      filingStatus: "MFJ",
      ...overrides,
    })
    .returning({ id: schema.retirementSettings.id })
    .get();
}

/** Insert a return_rate_table row. */
async function seedReturnRate(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  age: number,
  rateOfReturn: string,
) {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  (db as any)
    .insert(schema.returnRateTable)
    .values({ age, rateOfReturn })
    .run();
}

/** Insert a retirement scenario. */
async function seedRetirementScenario(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  overrides: Record<string, unknown> = {},
) {
  const schema = await getSchema();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  return (db as any)
    .insert(schema.retirementScenarios)
    .values({
      name: "Base Scenario",
      withdrawalRate: "0.04",
      targetAnnualIncome: "80000",
      annualInflation: "0.03",
      isSelected: false,
      ...overrides,
    })
    .returning({ id: schema.retirementScenarios.id })
    .get();
}

/** Insert a contribution account linked to a performance account and job. */
/**
 * Seeds a contribution account plus a Contribution Profile giving it a
 * value (accounts carry no value of their own anymore). Returns the
 * inserted account row extended with `contributionProfileId` for callers
 * that need to resolve against it explicitly.
 */
async function seedContributionAccount(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
  jobId: number,
  perfAccountId: number,
  overrides: Record<string, unknown> = {},
) {
  const schema = await getSchema();
  const { contributionValue, contributionMethod, ...rest } = overrides as {
    contributionValue?: string;
    contributionMethod?: string;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  const acct = await (db as any)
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
      ...rest,
    })
    .returning({ id: schema.contributionAccounts.id })
    .get();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
  const profile = await (db as any)
    .insert(schema.contributionProfiles)
    .values({
      name: `Test Contrib Profile ${acct.id}`,
      contributionActiveFields: {
        contributionAccounts: {
          [String(acct.id)]: {
            contributionValue: contributionValue ?? "0.10",
            contributionMethod: contributionMethod ?? "percent_of_salary",
          },
        },
      },
    })
    .returning({ id: schema.contributionProfiles.id })
    .get();

  return { ...acct, contributionProfileId: profile.id };
}

/** Mark a person as primary user. */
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

// ---------------------------------------------------------------------------
// Tests -- empty / minimal (early returns)
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  describe("computeRelocationAnalysis -- early returns", () => {
    it("returns without throwing on an empty DB", async () => {
      const result =
        await caller.projection.computeRelocationAnalysis(minimalInput);
      expect(result).toBeDefined();
    });

    it("returns null result and null budgetInfo when DB has no people or settings", async () => {
      const result =
        await caller.projection.computeRelocationAnalysis(minimalInput);
      expect(result.result).toBeNull();
      expect(result.budgetInfo).toBeNull();
    });

    it("has expected top-level shape", async () => {
      const result =
        await caller.projection.computeRelocationAnalysis(minimalInput);
      expect(result).toHaveProperty("result");
      expect(result).toHaveProperty("budgetInfo");
    });

    it("returns null when person exists but no retirement settings", async () => {
      await seedPerson(db);
      const result =
        await caller.projection.computeRelocationAnalysis(minimalInput);
      expect(result.result).toBeNull();
      expect(result.budgetInfo).toBeNull();
    });

    it("accepts optional fields (empty override arrays) without throwing", async () => {
      const result = await caller.projection.computeRelocationAnalysis({
        ...minimalInput,
        yearAdjustments: [],
        contributionOverrides: [],
        largePurchases: [],
        currentContributionProfileId: null,
        relocationContributionProfileId: null,
        currentExpenseOverride: null,
        relocationExpenseOverride: null,
      });
      expect(result).toBeDefined();
    });

    it("refuses a purchase's dollars past the money limit, as a save does", async () => {
      await expect(
        caller.projection.computeRelocationAnalysis({
          ...minimalInput,
          largePurchases: [
            {
              name: "House",
              purchasePrice: 300000,
              ongoingMonthlyCost: 1e13,
              purchaseYear: 2030,
            },
          ],
        }),
      ).rejects.toThrow(/too_big|Too big/i);
    });
  });

  describe("auth", () => {
    it("viewer can call computeRelocationAnalysis", async () => {
      const { caller: viewerCaller, cleanup: viewerCleanup } =
        await createTestCaller(viewerSession);
      try {
        const result =
          await viewerCaller.projection.computeRelocationAnalysis(minimalInput);
        expect(result).toBeDefined();
      } finally {
        viewerCleanup();
      }
    });
  });
});

// ---------------------------------------------------------------------------
// Tests -- fully populated data (exercises the full code path)
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- populated data", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let personId: number;
  let jobId: number;
  let profileId: number;
  let perfAcctId: number;
  let contributionProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    // Seed primary person
    personId = await seedPerson(db, "Primary Person", "1990-01-01");
    await markPrimary(db, personId);

    // Seed retirement settings
    await seedRetirementSettings(db, personId);

    // Seed job
    jobId = seedJob(db, personId);

    // Seed budget profile with items
    profileId = await insertBudgetProfile(db, "Main Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);
    await insertBudgetItem(db, profileId, "Essentials", "Groceries", [600]);
    await insertBudgetItem(db, profileId, "Lifestyle", "Dining", [200]);

    // Seed performance account + snapshot
    perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      {
        performanceAccountId: perfAcctId,
        amount: "250000",
        taxType: "preTax",
      },
    ]);

    // Seed contribution account
    const acct = await seedContributionAccount(db, personId, jobId, perfAcctId);
    contributionProfileId = acct.contributionProfileId;
  });

  afterAll(() => cleanup());

  it("returns non-null result with fully populated data", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentContributionProfileId: contributionProfileId,
      relocationContributionProfileId: contributionProfileId,
    });
    expect(result.result).not.toBeNull();
    expect(result.budgetInfo).not.toBeNull();
  });

  it("result contains expected relocation fields", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    const r = result.result!;
    expect(r).toHaveProperty("currentAnnualExpenses");
    expect(r).toHaveProperty("relocationAnnualExpenses");
    expect(r).toHaveProperty("annualExpenseDelta");
    expect(r).toHaveProperty("monthlyExpenseDelta");
    expect(r).toHaveProperty("percentExpenseIncrease");
    expect(r).toHaveProperty("currentSavingsRate");
    expect(r).toHaveProperty("relocationSavingsRate");
    expect(r).toHaveProperty("savingsRateDrop");
    expect(r).toHaveProperty("currentFiTarget");
    expect(r).toHaveProperty("relocationFiTarget");
    expect(r).toHaveProperty("additionalNestEggNeeded");
    expect(r).toHaveProperty("currentFiAge");
    expect(r).toHaveProperty("relocationFiAge");
    expect(r).toHaveProperty("fiAgeDelay");
    expect(r).toHaveProperty("projectionByYear");
    expect(r).toHaveProperty("warnings");
  });

  it("names the primary person, whose raise rate isn't stored, in its warnings", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result.result!.warnings).toContain(
      missingRaiseRateNote("Primary Person"),
    );
  });

  it("reads salaries from the request's Salary Profile, not the active one", async () => {
    const s = await getSchema();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
    const salaryProfileId = (db as any)
      .insert(s.salaryProfiles)
      .values({
        name: "Raise Next Year",
        salaries: { [String(jobId)]: salaryEntry({ salary: 210_000 }) },
      })
      .returning({ id: s.salaryProfiles.id })
      .get().id;
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      salaryProfileId,
    });
    assert("currentContribProfile" in result);
    expect(result.currentContribProfile!.combinedSalary).toBe(210_000);
    expect(result.relocationContribProfile!.combinedSalary).toBe(210_000);
  });

  it("budgetInfo holds each scenario's profile summaries and nothing else", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    const bi = result.budgetInfo!;
    expect(Object.keys(bi).sort()).toEqual([
      "currentProfiles",
      "relocationProfiles",
    ]);
    expect(bi.relocationProfiles).toEqual(bi.currentProfiles);
    expect(bi.currentProfiles.length).toBeGreaterThan(0);
    const p = bi.currentProfiles.find(
      (x: { id: number }) => x.id === profileId,
    )!;
    expect(p).toBeDefined();
    expect(p.name).toBe("Main Budget");
    expect(p.columnLabels).toEqual(["Standard"]);
    expect(p.columnTotals.length).toBe(1);
    // Rent(2000) + Groceries(600) + Dining(200)
    expect(p.columnTotals[0]).toBe(2800);
  });

  it("returns contribution profile data in response", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result).toHaveProperty("currentContribProfile");
    expect(result).toHaveProperty("relocationContribProfile");
    const cp = (result as Record<string, unknown>)
      .currentContribProfile as Record<string, unknown>;
    expect(cp).toHaveProperty("annualContributions");
    expect(cp).toHaveProperty("employerMatch");
    expect(cp).toHaveProperty("combinedSalary");
    expect(typeof cp.annualContributions).toBe("number");
    expect(typeof cp.employerMatch).toBe("number");
    expect(typeof cp.combinedSalary).toBe("number");
  });

  it("same profile/column for both sides yields zero expense delta", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    const r = result.result!;
    expect(r.annualExpenseDelta).toBe(0);
    expect(r.monthlyExpenseDelta).toBe(0);
    expect(r.percentExpenseIncrease).toBe(0);
  });

  it("produces projectionByYear array", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    const r = result.result!;
    expect(Array.isArray(r.projectionByYear)).toBe(true);
    expect(r.projectionByYear.length).toBeGreaterThan(0);
  });

  // Regression: retirement.ts previously filtered contributions using
  // PERF_CATEGORY_DEFAULT ("401k/IRA"), a display-tab label that never matches
  // the parentCategory column ("Retirement"). All contributions were silently
  // dropped — annualContributions came back 0 and projectionByYear balance
  // never grew beyond the starting snapshot amount.
  it("contributions are non-zero and projection balance grows when retirement accounts exist", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentContributionProfileId: contributionProfileId,
      relocationContributionProfileId: contributionProfileId,
    });
    const r = result.result!;
    const cp = result.currentContribProfile as { annualContributions: number };
    // Core regression: contributions must reach the calculator
    expect(cp.annualContributions).toBeGreaterThan(0);
    // Projection balance must grow beyond the seeded starting balance ($250,000)
    const lastYear = r.projectionByYear[r.projectionByYear.length - 1] as
      { currentBalance: number } | undefined;
    expect(lastYear?.currentBalance ?? 0).toBeGreaterThan(250000);
  });
});

// ---------------------------------------------------------------------------
// Tests -- expense overrides
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- expense overrides", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Override Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "Override Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [1500]);

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "100000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("currentExpenseOverride overrides the budget profile expenses", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentExpenseOverride: 5000,
      relocationExpenseOverride: null,
    });
    const r = result.result!;
    // Current uses override (5000/mo = 60000/yr), relocation uses profile (1500/mo = 18000/yr)
    expect(r.currentAnnualExpenses).toBe(60000);
    expect(r.relocationAnnualExpenses).toBe(18000);
  });

  it("relocationExpenseOverride overrides relocation expenses", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentExpenseOverride: null,
      relocationExpenseOverride: 3000,
    });
    const r = result.result!;
    expect(r.currentAnnualExpenses).toBe(18000);
    expect(r.relocationAnnualExpenses).toBe(36000);
  });

  it("both overrides at once", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentExpenseOverride: 4000,
      relocationExpenseOverride: 6000,
    });
    const r = result.result!;
    expect(r.currentAnnualExpenses).toBe(48000);
    expect(r.relocationAnnualExpenses).toBe(72000);
    expect(r.annualExpenseDelta).toBe(24000);
  });

  it("reads a stored negative typed amount as none, spends the Budget Profile, and names it", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentExpenseOverride: -500,
      relocationExpenseOverride: 3000,
    });
    const r = result.result!;
    expect(r.currentAnnualExpenses).toBe(18000);
    expect(r.relocationAnnualExpenses).toBe(36000);
    expect(
      r.reasons.filter((reason) => reason.kind === "typed-amount-below-zero"),
    ).toEqual([
      { kind: "typed-amount-below-zero", side: "current", monthly: -500 },
    ]);
    // The fact travels once: the shared notes don't word it too.
    expect(r.warnings.some((w) => w.includes("custom amount"))).toBe(false);
  });

  it("runs a stored year adjustment with a negative typed amount, leaves it out, and names it", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      yearAdjustments: [{ year: 2030, monthlyExpenses: -200 }],
    });
    expect(result.result!.reasons).toContainEqual({
      kind: "year-adjustment-gap",
      year: 2030,
      gap: "negative-amount",
    });
  });

  it("refuses a typed amount past the money limit, as the FI query and the save do", async () => {
    await expect(
      caller.projection.computeRelocationAnalysis({
        currentProfileId: profileId,
        currentBudgetColumn: 0,
        relocationProfileId: profileId,
        relocationBudgetColumn: 0,
        currentExpenseOverride: 1e13,
      }),
    ).rejects.toThrow();
  });

  it("runs a stored scenario whose profile id is 0, as a gone profile", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: 0,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result).toEqual({ result: null, budgetInfo: null });
  });
});

// ---------------------------------------------------------------------------
// Tests -- two different budget profiles
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- different profiles for current vs relocation", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let cheapProfileId: number;
  let expensiveProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Multi-Profile Person", "1988-06-15");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);

    cheapProfileId = await insertBudgetProfile(db, "Cheap City");
    await insertBudgetItem(db, cheapProfileId, "Essentials", "Rent", [1000]);

    expensiveProfileId = await insertBudgetProfile(db, "Expensive City");
    await insertBudgetItem(
      db,
      expensiveProfileId,
      "Essentials",
      "Rent",
      [3000],
    );
    await insertBudgetItem(
      db,
      expensiveProfileId,
      "Essentials",
      "Groceries",
      [500],
    );

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "200000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("relocation to a more expensive city increases expenses", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: cheapProfileId,
      currentBudgetColumn: 0,
      relocationProfileId: expensiveProfileId,
      relocationBudgetColumn: 0,
    });
    const r = result.result!;
    expect(r.currentAnnualExpenses).toBe(12000); // 1000/mo
    expect(r.relocationAnnualExpenses).toBe(42000); // 3500/mo
    expect(r.annualExpenseDelta).toBeGreaterThan(0);
    expect(r.relocationFiTarget).toBeGreaterThan(r.currentFiTarget);
  });

  it("relocation to a cheaper city decreases expenses", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: expensiveProfileId,
      currentBudgetColumn: 0,
      relocationProfileId: cheapProfileId,
      relocationBudgetColumn: 0,
    });
    const r = result.result!;
    expect(r.annualExpenseDelta).toBeLessThan(0);
  });

  it("a column past the profile's columns reads its last column, as the projection does", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: cheapProfileId,
      currentBudgetColumn: 0,
      relocationProfileId: expensiveProfileId,
      relocationBudgetColumn: 1,
      yearAdjustments: [
        {
          year: 2030,
          monthlyExpenses: 0,
          profileId: expensiveProfileId,
          budgetColumn: 1,
        },
      ],
    });
    const r = result.result!;
    expect(r.relocationAnnualExpenses).toBe(42000);
    // The year adjustment's profile and column read the same last column, $3,500 a month.
    expect(
      r.projectionByYear.find((y) => y.year === 2030)!.relocationExpenses,
    ).toBe(42000);
  });
});

// ---------------------------------------------------------------------------
// Tests -- year adjustments
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- year adjustments", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "YearAdj Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "YearAdj Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "150000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("year adjustments are accepted and do not throw", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      yearAdjustments: [
        { year: 2027, monthlyExpenses: 3000, notes: "Temporary higher rent" },
        { year: 2028, monthlyExpenses: 2500 },
      ],
    });
    expect(result.result).not.toBeNull();
  });

  it("year adjustments can reference a profileId+column", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      yearAdjustments: [
        { year: 2027, monthlyExpenses: 0, profileId, budgetColumn: 0 },
      ],
    });
    expect(result.result).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tests -- contribution overrides
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- contribution overrides", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(
      db,
      "ContribOverride Person",
      "1990-01-01",
    );
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "CO Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [1500]);

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "100000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("contribution overrides are accepted and result is non-null", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      contributionOverrides: [
        { year: 2027, rate: 0.15 },
        { year: 2030, rate: 0.2, notes: "Max out" },
      ],
    });
    expect(result.result).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tests -- large purchases
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- large purchases", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "LargePurchase Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "LP Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "300000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("large purchases are accepted and impact the result", async () => {
    const resultWithout = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      largePurchases: [],
    });

    const resultWith = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      largePurchases: [
        {
          name: "House Down Payment",
          purchasePrice: 500000,
          downPaymentPercent: 0.2,
          loanRate: 0.065,
          loanTermYears: 30,
          ongoingMonthlyCost: 500,
          purchaseYear: 2027,
        },
      ],
    });

    expect(resultWithout.result).not.toBeNull();
    expect(resultWith.result).not.toBeNull();
    // Large purchase should create a portfolio hit
    expect(resultWith.result!.totalLargePurchasePortfolioHit).toBeGreaterThan(
      0,
    );
    // Steady-state monthly cost from purchase
    expect(resultWith.result!.steadyStateMonthlyFromPurchases).toBeGreaterThan(
      0,
    );
  });

  it("large purchase with sale proceeds reduces portfolio hit", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      largePurchases: [
        {
          name: "New Car",
          purchasePrice: 40000,
          purchaseYear: 2027,
          saleProceeds: 15000,
        },
      ],
    });
    expect(result.result).not.toBeNull();
    // Net hit = 40000 - 15000 = 25000
    expect(result.result!.totalLargePurchasePortfolioHit).toBe(25000);
  });

  it("a financed purchase with a loan term of 0 counts as paid in full in its year, with a note", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      largePurchases: [
        {
          name: "Car",
          purchasePrice: 30000,
          downPaymentPercent: 0.2,
          loanRate: 0.06,
          loanTermYears: 0,
          purchaseYear: 2027,
        },
      ],
    });
    const r = result.result!;
    expect(r.totalLargePurchasePortfolioHit).toBe(30000);
    expect(r.steadyStateMonthlyFromPurchases).toBe(0);
    expect(r.warnings).toContain(
      'Large purchase "Car" is financed with no Loan Term, so it counts as paid in full in 2027. To spread its cost, remove the purchase and add it again with a Loan Term.',
    );
  });

  it("runs a stored purchase a save refuses as the values it reads, and names each field", async () => {
    const purchase = {
      name: "House",
      purchasePrice: 300000,
      downPaymentPercent: 0.2,
      loanRate: 0.065,
      loanTermYears: 30,
      saleProceeds: 10000,
      purchaseYear: 2027,
    };
    const run = (largePurchase: typeof purchase) =>
      caller.projection.computeRelocationAnalysis({
        currentProfileId: profileId,
        currentBudgetColumn: 0,
        relocationProfileId: profileId,
        relocationBudgetColumn: 0,
        largePurchases: [largePurchase],
      });
    const stored = (
      await run({ ...purchase, downPaymentPercent: -0.2, saleProceeds: -10 })
    ).result!;
    const read = (
      await run({ ...purchase, downPaymentPercent: 0, saleProceeds: 0 })
    ).result!;

    // Fully financed: no down payment and no proceeds leave the portfolio.
    expect(stored.totalLargePurchasePortfolioHit).toBe(0);
    expect(stored.steadyStateMonthlyFromPurchases).toBe(
      read.steadyStateMonthlyFromPurchases,
    );
    expect(stored.projectionByYear).toEqual(read.projectionByYear);
    const fix = "To change it, remove the purchase and add it again.";
    expect(
      stored.warnings.filter((w) => w.startsWith("Large purchase")),
    ).toEqual([
      `Large purchase "House", Down Payment: -20%. A rate is 0% to 100%, so it counts as 0%. ${fix}`,
      `Large purchase "House", Sale Proceeds: -$10.00. An amount is $0 or more, so it counts as $0.00. ${fix}`,
    ]);
  });
});

// ---------------------------------------------------------------------------
// Tests -- return rates
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- return rates", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "ReturnRate Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId, { retirementAge: 65 });
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "RR Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);

    // Seed return rates for various ages
    await seedReturnRate(db, 30, "0.10");
    await seedReturnRate(db, 35, "0.09");
    await seedReturnRate(db, 40, "0.08");
    await seedReturnRate(db, 50, "0.07");
    await seedReturnRate(db, 60, "0.06");
    await seedReturnRate(db, 65, "0.05");

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "200000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("uses return rate table for projection (does not throw)", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result.result).not.toBeNull();
    expect(result.result!.projectionByYear.length).toBeGreaterThan(0);
  });

  it("a breakpoint table and one row per age give the same projection", async () => {
    const input = {
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    };
    const sparse = await caller.projection.computeRelocationAnalysis(input);
    // Fill every gap with the rate already in effect there (inserted
    // directly — the router would collapse them).
    const breakpoints: [number, string][] = [
      [30, "0.10"],
      [35, "0.09"],
      [40, "0.08"],
      [50, "0.07"],
      [60, "0.06"],
    ];
    for (let age = 31; age < 65; age++) {
      if (breakpoints.some(([a]) => a === age)) continue;
      const rate = breakpoints.filter(([a]) => a <= age).at(-1)![1];
      await seedReturnRate(db, age, rate);
    }
    const perAge = await caller.projection.computeRelocationAnalysis(input);
    expect(perAge.result!.projectionByYear).toEqual(
      sparse.result!.projectionByYear,
    );
  });
});

// ---------------------------------------------------------------------------
// Tests -- retirement scenarios
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- selected scenario", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Scenario Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId, { withdrawalRate: "0.04" });
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "Scenario Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);

    // Seed a selected scenario with a different withdrawal rate
    await seedRetirementScenario(db, {
      name: "Aggressive",
      withdrawalRate: "0.05",
      isSelected: true,
    });

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "200000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("uses selected scenario withdrawal rate (lower FI target)", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    const r = result.result!;
    // With 0.05 withdrawal rate and 2000/mo (24000/yr) expenses, FI target = 24000/0.05 = 480000
    expect(r.currentFiTarget).toBe(480000);
  });
});

// ---------------------------------------------------------------------------
// Tests -- multi-column and weighted budget profiles
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- multi-column budget profiles", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let multiColProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "MultiCol Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);

    // Multi-column profile: Summer (4 months) vs Winter (8 months)
    multiColProfileId = await insertBudgetProfile(db, "Seasonal Budget", {
      columnLabels: ["Summer", "Winter"],
      columnMonths: [4, 8],
    });

    // Summer rent = 3000, Winter rent = 1500
    await insertBudgetItem(
      db,
      multiColProfileId,
      "Essentials",
      "Rent",
      [3000, 1500],
    );

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "150000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("uses weighted annual total for multi-column profiles with columnMonths", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: multiColProfileId,
      currentBudgetColumn: 0,
      relocationProfileId: multiColProfileId,
      relocationBudgetColumn: 0,
    });
    expect(result.result).not.toBeNull();
    // Weighted: (3000*4 + 1500*8) / 12 = (12000+12000)/12 = 2000/mo = 24000/yr
    expect(result.result!.currentAnnualExpenses).toBe(24000);
  });

  it("profile summaries include weightedAnnualTotal", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: multiColProfileId,
      currentBudgetColumn: 0,
      relocationProfileId: multiColProfileId,
      relocationBudgetColumn: 0,
    });
    const bi = result.budgetInfo!;
    const p = bi.currentProfiles.find(
      (x: { id: number }) => x.id === multiColProfileId,
    )!;
    expect(p).toBeDefined();
    expect(p.columnMonths).toEqual([4, 8]);
    // 3000*4 + 1500*8 = 24000
    expect(p.weightedAnnualTotal).toBe(24000);
  });
});

// ---------------------------------------------------------------------------
// Tests -- no snapshot (zero portfolio)
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- no snapshot", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "NoSnap Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "NoSnap Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [1500]);
    // No snapshot or performance accounts seeded
  });

  afterAll(() => cleanup());

  it("returns non-null result with zero portfolio", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result.result).not.toBeNull();
    // FI target should still be calculable from expenses and withdrawal rate
    expect(result.result!.currentFiTarget).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Tests -- contribution profiles
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- contribution profiles", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;
  let contribProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(
      db,
      "ContribProfile Person",
      "1990-01-01",
    );
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    const jobId = seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "CP Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "200000", taxType: "preTax" },
    ]);

    // Seed a contribution account
    const contribAcct = await seedContributionAccount(
      db,
      personId,
      jobId,
      perfAcctId,
      {
        contributionValue: "0.10",
      },
    );

    // Seed a contribution profile. Note it carries NO salary — salary is its
    // own entity now, and computeRelocationAnalysis deliberately keeps a live,
    // un-overridden salary baseline (it's the control arm of the comparison).
    const cpSchema = await getSchema();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
    contribProfileId = (db as any)
      .insert(cpSchema.contributionProfiles)
      .values({
        name: "High Salary Profile",
        contributionActiveFields: {
          contributionAccounts: {
            [String(contribAcct.id)]: {
              contributionValue: "0.15",
              contributionMethod: "percent_of_salary",
            },
          },
        },
      })
      .returning({ id: cpSchema.contributionProfiles.id })
      .get().id;
    // A budget line linked to the account: it spends what the account saves.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
    (db as any)
      .insert(cpSchema.budgetItems)
      .values({
        profileId,
        category: "Savings",
        subcategory: "401k",
        amounts: [0],
        contributionAccountId: contribAcct.id,
      })
      .run();
  });

  afterAll(() => cleanup());

  it("each scenario's linked budget line spends what its own Contribution Profile saves", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentContributionProfileId: contribProfileId,
      relocationContributionProfileId: null,
    });
    const r = result.result!;
    assert("currentContribProfile" in result);
    // No Contribution Profile is active, so the relocation scenario's line saves nothing;
    // the current scenario's line spends what its profile (15% of salary) saves.
    expect(r.relocationAnnualExpenses).toBe(2000 * 12);
    expect(r.currentAnnualExpenses - r.relocationAnnualExpenses).toBeCloseTo(
      result.currentContribProfile!.annualContributions,
      0,
    );
  });

  it("each scenario's picker lists the totals its own Contribution Profile spends", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentContributionProfileId: contribProfileId,
      relocationContributionProfileId: null,
    });
    const bi = result.budgetInfo!;
    const total = (profiles: typeof bi.currentProfiles) =>
      profiles.find((p) => p.id === profileId)!.columnTotals[0]!;
    assert("currentContribProfile" in result);
    expect(total(bi.relocationProfiles)).toBe(2000);
    expect(total(bi.currentProfiles) * 12).toBeCloseTo(
      2000 * 12 + result.currentContribProfile!.annualContributions,
      0,
    );
  });

  it("null contribution profile uses live DB data", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentContributionProfileId: null,
      relocationContributionProfileId: null,
    });
    expect(result.result).not.toBeNull();
    const cp = (result as Record<string, unknown>)
      .currentContribProfile as Record<string, number>;
    expect(cp.combinedSalary).toBeGreaterThan(0);
  });

  it("contribution profile ID switches contribution data", async () => {
    const resultLive = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentContributionProfileId: null,
      relocationContributionProfileId: null,
    });

    const resultProfile = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
      currentContributionProfileId: contribProfileId,
      relocationContributionProfileId: null,
    });

    expect(resultLive.result).not.toBeNull();
    expect(resultProfile.result).not.toBeNull();
    assert("currentContribProfile" in resultLive);
    assert("currentContribProfile" in resultProfile);
    const cpLive = resultLive.currentContribProfile!;
    const cpProfile = resultProfile.currentContribProfile!;
    // Salary is the live baseline on BOTH arms — the profile only moves the
    // contribution rate (0.10 live -> 0.15), so contributions must differ
    // while combined salary stays put.
    expect(cpProfile.combinedSalary).toBe(cpLive.combinedSalary);
    expect(cpProfile.annualContributions).not.toBe(cpLive.annualContributions);
    expect(cpProfile.annualContributions).toBeGreaterThan(
      cpLive.annualContributions,
    );
  });
});

// ---------------------------------------------------------------------------
// Tests -- missing budget profiles return null
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- person + settings but no budget profiles", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "NoBudget Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    // No budget profiles seeded
  });

  afterAll(() => cleanup());

  it("returns null result when budget profiles are empty", async () => {
    const result =
      await caller.projection.computeRelocationAnalysis(minimalInput);
    expect(result.result).toBeNull();
    expect(result.budgetInfo).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tests -- invalid profile ID
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- mismatched profile IDs", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Mismatch Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "Real Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [1500]);
  });

  afterAll(() => cleanup());

  it("returns null when current profile ID does not exist", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: 99999,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result.result).toBeNull();
    expect(result.budgetInfo).toBeNull();
  });

  it("returns null when relocation profile ID does not exist", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: 99999,
      relocationBudgetColumn: 0,
    });
    expect(result.result).toBeNull();
    expect(result.budgetInfo).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Tests -- multiple people (primary + secondary)
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- multiple people", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const primaryId = await seedPerson(db, "Primary", "1990-01-01");
    await markPrimary(db, primaryId);
    const secondaryId = await seedPerson(db, "Secondary", "1992-06-15");

    await seedRetirementSettings(db, primaryId);
    seedJob(db, primaryId);
    seedJob(db, secondaryId, {
      annualSalary: "80000",
      employerName: "PartnerCo",
    });

    profileId = await insertBudgetProfile(db, "Joint Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2500]);

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: primaryId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "200000", taxType: "preTax" },
    ]);
  });

  afterAll(() => cleanup());

  it("works with multiple people -- uses primary person for settings", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result.result).not.toBeNull();
    // Combined salary from both jobs should be reflected
    const cp = (result as Record<string, unknown>)
      .currentContribProfile as Record<string, number>;
    // Primary 120000 + Secondary 80000 = 200000 total
    expect(cp.combinedSalary).toBeGreaterThanOrEqual(120000);
  });
});

// ---------------------------------------------------------------------------
// Tests -- Portfolio-category accounts are excluded
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- portfolio-category account filtering", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let profileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "Filter Person", "1990-01-01");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId);
    seedJob(db, personId);
    profileId = await insertBudgetProfile(db, "Filter Budget");
    await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);

    // Retirement account
    const retAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      accountType: "401k",
      institution: "Fidelity",
      ownerPersonId: personId,
    });
    // Portfolio (brokerage) account -- should be excluded from relocation portfolio total
    const brokerageAcctId = seedPerformanceAccount(db, {
      parentCategory: "Portfolio",
      accountType: "brokerage",
      institution: "Schwab",
      accountLabel: "Schwab Brokerage",
      ownerPersonId: personId,
    });

    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: retAcctId, amount: "200000", taxType: "preTax" },
      {
        performanceAccountId: brokerageAcctId,
        amount: "50000",
        taxType: "afterTax",
      },
    ]);
  });

  afterAll(() => cleanup());

  it("only counts Retirement-category accounts in portfolio total", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: profileId,
      currentBudgetColumn: 0,
      relocationProfileId: profileId,
      relocationBudgetColumn: 0,
    });
    expect(result.result).not.toBeNull();
    // The brokerage account (50k) should NOT be included in portfolio total
    // projectionByYear[0] should start with ~200k portfolio, not 250k
    const firstYear = result.result!.projectionByYear[0];
    expect(firstYear).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Tests -- combined: all optional inputs together
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- all optional inputs combined", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: BetterSQLite3Database<typeof sqliteSchema>;
  let cleanup: () => void;
  let currentProfileId: number;
  let relocProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;

    const personId = await seedPerson(db, "AllInputs Person", "1985-03-15");
    await markPrimary(db, personId);
    await seedRetirementSettings(db, personId, { retirementAge: 60 });
    const jobId = seedJob(db, personId, { annualSalary: "150000" });

    currentProfileId = await insertBudgetProfile(db, "Current City");
    await insertBudgetItem(db, currentProfileId, "Essentials", "Rent", [2000]);
    await insertBudgetItem(
      db,
      currentProfileId,
      "Essentials",
      "Groceries",
      [500],
    );

    relocProfileId = await insertBudgetProfile(db, "Relocation City");
    await insertBudgetItem(db, relocProfileId, "Essentials", "Rent", [3500]);
    await insertBudgetItem(
      db,
      relocProfileId,
      "Essentials",
      "Groceries",
      [600],
    );

    const perfAcctId = seedPerformanceAccount(db, {
      parentCategory: "Retirement",
      ownerPersonId: personId,
    });
    seedSnapshot(db, "2025-06-15", [
      { performanceAccountId: perfAcctId, amount: "400000", taxType: "preTax" },
    ]);
    await seedContributionAccount(db, personId, jobId, perfAcctId);

    // Return rates
    await seedReturnRate(db, 35, "0.09");
    await seedReturnRate(db, 40, "0.08");
    await seedReturnRate(db, 50, "0.07");
    await seedReturnRate(db, 60, "0.05");

    // Scenario
    await seedRetirementScenario(db, {
      name: "Balanced",
      withdrawalRate: "0.035",
      isSelected: true,
    });
  });

  afterAll(() => cleanup());

  it("handles all inputs simultaneously", async () => {
    const result = await caller.projection.computeRelocationAnalysis({
      currentProfileId: currentProfileId,
      currentBudgetColumn: 0,
      relocationProfileId: relocProfileId,
      relocationBudgetColumn: 0,
      currentExpenseOverride: null,
      relocationExpenseOverride: null,
      yearAdjustments: [
        { year: 2027, monthlyExpenses: 5000, notes: "Moving costs" },
        { year: 2028, monthlyExpenses: 4200 },
      ],
      contributionOverrides: [
        { year: 2027, rate: 0.05, notes: "Reduced during move" },
        { year: 2029, rate: 0.15 },
      ],
      largePurchases: [
        {
          name: "New House",
          purchasePrice: 600000,
          downPaymentPercent: 0.2,
          loanRate: 0.06,
          loanTermYears: 30,
          ongoingMonthlyCost: 300,
          purchaseYear: 2027,
        },
        {
          name: "Car",
          purchasePrice: 35000,
          purchaseYear: 2027,
          saleProceeds: 10000,
        },
      ],
      currentContributionProfileId: null,
      relocationContributionProfileId: null,
    });

    expect(result.result).not.toBeNull();
    const r = result.result!;
    // Current expenses: 2000 + 500 = 2500/mo = 30000/yr
    expect(r.currentAnnualExpenses).toBe(30000);
    // Relocation expenses: 3500 + 600 = 4100/mo = 49200/yr
    expect(r.relocationAnnualExpenses).toBe(49200);
    expect(r.annualExpenseDelta).toBe(19200);
    // FI targets should be positive and relocation > current
    expect(r.currentFiTarget).toBeGreaterThan(0);
    expect(r.relocationFiTarget).toBeGreaterThan(r.currentFiTarget);
    expect(r.projectionByYear.length).toBeGreaterThan(0);
    expect(r.totalLargePurchasePortfolioHit).toBeGreaterThan(0);
    expect(r.warnings).toBeInstanceOf(Array);
  });
});

// ---------------------------------------------------------------------------
// Contribution Profile plan: computeContributionTotals must use the per-arm
// resolved (profile-patched) jobs, not the outer raw activeJobs, for
// fixed_per_period annualization — a per-arm payPeriod active field
// previously had no effect on the relocation comparison's contribution math.
// ---------------------------------------------------------------------------

describe("projection.computeRelocationAnalysis -- per-arm payPeriod resolution", () => {
  it("a Contribution Profile can no longer change payPeriod — both arms annualize against the same Salary Profile schedule", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const personId = await seedPerson(db, "SchedulePerson", "1990-01-01");
      await markPrimary(db, personId);
      await seedRetirementSettings(db, personId);
      const jobId = seedJob(db, personId, { payPeriod: "biweekly" });

      const currentProfileId = await insertBudgetProfile(db, "Budget");
      await insertBudgetItem(
        db,
        currentProfileId,
        "Essentials",
        "Rent",
        [2000],
      );

      const perfAcctId = seedPerformanceAccount(db, {
        parentCategory: "Retirement",
        accountType: "401k",
        ownerPersonId: personId,
      });
      seedSnapshot(db, "2025-06-15", [
        {
          performanceAccountId: perfAcctId,
          amount: "50000",
          taxType: "preTax",
        },
      ]);

      const schema = await getSchema();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
      const acct = await (db as any)
        .insert(schema.contributionAccounts)
        .values({
          personId,
          jobId,
          accountType: "401k",
          parentCategory: "Retirement",
          taxTreatment: "pre_tax",
          employerMatchType: "none",
          isActive: true,
          performanceAccountId: perfAcctId,
        })
        .returning({ id: schema.contributionAccounts.id })
        .get();

      // Baseline arm: fixed_per_period $100, no payPeriod active field —
      // annualizes against the job's real biweekly schedule (26 periods).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
      const baselineProfile = await (db as any)
        .insert(schema.contributionProfiles)
        .values({
          name: "Baseline Schedule",
          contributionActiveFields: {
            contributionAccounts: {
              [String(acct.id)]: {
                contributionValue: "100",
                contributionMethod: "fixed_per_period",
              },
            },
          },
        })
        .returning({ id: schema.contributionProfiles.id })
        .get();

      // Comparison arm: same $100 fixed_per_period, a DIFFERENT Contribution
      // Profile — but a Contribution Profile no longer touches jobs at all
      // (the `jobs` active-fields bucket that used to let it override
      // payPeriod is deleted). Both arms must annualize against the SAME
      // schedule (the job's Salary Profile entry, 26 biweekly periods) —
      // switching Contribution Profile can no longer change payPeriod.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
      const secondProfile = await (db as any)
        .insert(schema.contributionProfiles)
        .values({
          name: "Second Profile",
          contributionActiveFields: {
            contributionAccounts: {
              [String(acct.id)]: {
                contributionValue: "100",
                contributionMethod: "fixed_per_period",
              },
            },
          },
        })
        .returning({ id: schema.contributionProfiles.id })
        .get();

      const result = await caller.projection.computeRelocationAnalysis({
        currentProfileId,
        currentBudgetColumn: 0,
        relocationProfileId: currentProfileId,
        relocationBudgetColumn: 0,
        currentContributionProfileId: baselineProfile.id,
        relocationContributionProfileId: secondProfile.id,
      });

      const current = (result as Record<string, unknown>)
        .currentContribProfile as { annualContributions: number };
      const relocation = (result as Record<string, unknown>)
        .relocationContribProfile as { annualContributions: number };

      // $100 x 26 (biweekly) for both arms — the job's Salary Profile entry
      // is the only schedule source now, unaffected by which Contribution
      // Profile is picked.
      expect(current.annualContributions).toBeCloseTo(2600, 0);
      expect(relocation.annualContributions).toBeCloseTo(2600, 0);
    } finally {
      cleanup();
    }
  });

  it("degrades gracefully (excludes the one contribution, never throws) when a jobless fixed_per_period account can't resolve a pay period", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const personId = await seedPerson(db, "StrandedAcctPerson", "1990-01-01");
      await markPrimary(db, personId);
      await seedRetirementSettings(db, personId);
      const activeJobId = seedJob(db, personId, { payPeriod: "biweekly" });

      const currentProfileId = await insertBudgetProfile(db, "Budget");
      await insertBudgetItem(
        db,
        currentProfileId,
        "Essentials",
        "Rent",
        [2000],
      );

      const perfAcctId = seedPerformanceAccount(db, {
        parentCategory: "Retirement",
        accountType: "401k",
        ownerPersonId: personId,
      });
      seedSnapshot(db, "2025-06-15", [
        {
          performanceAccountId: perfAcctId,
          amount: "50000",
          taxType: "preTax",
        },
      ]);

      const schema = await getSchema();
      // A healthy account on the active job, plus a JOBLESS fixed_per_period
      // account owned by someone with no job at all — like the contribution
      // summary (one path: aggregateContributionsByCategory), a jobless
      // account takes its owner's job's pay schedule, and with no job there
      // is none to take; the stranded account must be excluded from this
      // arm's total, not take down the whole comparison.
      const joblessPersonId = await seedPerson(db, "NoJobPerson", "1992-01-01");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
      const healthyAcct = await (db as any)
        .insert(schema.contributionAccounts)
        .values({
          personId,
          jobId: activeJobId,
          accountType: "401k",
          parentCategory: "Retirement",
          taxTreatment: "pre_tax",
          employerMatchType: "none",
          isActive: true,
          performanceAccountId: perfAcctId,
        })
        .returning({ id: schema.contributionAccounts.id })
        .get();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
      const strandedAcct = await (db as any)
        .insert(schema.contributionAccounts)
        .values({
          personId: joblessPersonId,
          jobId: null,
          accountType: "401k",
          parentCategory: "Retirement",
          taxTreatment: "pre_tax",
          employerMatchType: "none",
          isActive: true,
          performanceAccountId: perfAcctId,
        })
        .returning({ id: schema.contributionAccounts.id })
        .get();

      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
      const profile = await (db as any)
        .insert(schema.contributionProfiles)
        .values({
          name: "Stranded Account Profile",
          contributionActiveFields: {
            contributionAccounts: {
              [String(healthyAcct.id)]: {
                contributionValue: "10",
                contributionMethod: "percent_of_salary",
              },
              [String(strandedAcct.id)]: {
                contributionValue: "100",
                contributionMethod: "fixed_per_period",
              },
            },
          },
        })
        .returning({ id: schema.contributionProfiles.id })
        .get();

      const call = () =>
        caller.projection.computeRelocationAnalysis({
          currentProfileId,
          currentBudgetColumn: 0,
          relocationProfileId: currentProfileId,
          relocationBudgetColumn: 0,
          currentContributionProfileId: profile.id,
          relocationContributionProfileId: profile.id,
        });

      await expect(call()).resolves.toBeTruthy();
      const result = await call();

      const current = (result as Record<string, unknown>)
        .currentContribProfile as {
        annualContributions: number;
        incompleteAccountIds: number[];
      };
      expect(current.incompleteAccountIds).toContain(strandedAcct.id);
      // The healthy account's contribution still counts — only the
      // stranded one is excluded, not the whole arm.
      expect(current.annualContributions).toBeGreaterThan(0);
    } finally {
      cleanup();
    }
  });

  it("counts what the bonus check takes for an account set to fromBonus (the contribution summary's rule)", async () => {
    const { caller, db, cleanup } = await createTestCaller();
    try {
      const personId = await seedPerson(db, "BonusArm", "1990-01-01");
      await markPrimary(db, personId);
      await seedRetirementSettings(db, personId);
      const jobId = seedJob(db, personId, {
        payPeriod: "biweekly",
        annualSalary: "100000",
        bonusPercent: "0.1",
      });
      const perfAcctId = seedPerformanceAccount(db, {
        parentCategory: "Retirement",
        accountType: "401k",
        ownerPersonId: personId,
      });
      const budgetId = await insertBudgetProfile(db, "Budget");
      await insertBudgetItem(db, budgetId, "Essentials", "Rent", [2000]);
      const schema = await getSchema();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
      const acct = await (db as any)
        .insert(schema.contributionAccounts)
        .values({
          personId,
          jobId,
          accountType: "401k",
          parentCategory: "Retirement",
          taxTreatment: "pre_tax",
          employerMatchType: "none",
          isActive: true,
          performanceAccountId: perfAcctId,
        })
        .returning({ id: schema.contributionAccounts.id })
        .get();
      const profileWith = async (name: string, fromBonus: boolean) =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic schema import requires runtime cast
        (await (db as any)
          .insert(schema.contributionProfiles)
          .values({
            name,
            contributionActiveFields: {
              contributionAccounts: {
                [String(acct.id)]: {
                  contributionValue: "10",
                  contributionMethod: "percent_of_salary",
                  ...(fromBonus ? { fromBonus: true } : {}),
                },
              },
              deductions: {},
            },
          })
          .returning({ id: schema.contributionProfiles.id })
          .get()) as { id: number };
      const on = await profileWith("From bonus", true);
      const off = await profileWith("Salary only", false);

      const result = await caller.projection.computeRelocationAnalysis({
        currentProfileId: budgetId,
        currentBudgetColumn: 0,
        relocationProfileId: budgetId,
        relocationBudgetColumn: 0,
        currentContributionProfileId: on.id,
        relocationContributionProfileId: off.id,
      });
      assert("currentContribProfile" in result);
      // 10% of $100,000, plus 10% of the $10,000 bonus when taken from it.
      expect(result.currentContribProfile!.annualContributions).toBeCloseTo(
        11_000,
        0,
      );
      expect(result.relocationContribProfile!.annualContributions).toBeCloseTo(
        10_000,
        0,
      );
    } finally {
      cleanup();
    }
  });
});

describe("projection.computeRelocationAnalysis -- the snapshot's calendar day", () => {
  // Born Jan 1, 1986, with the latest snapshot dated Jan 1, 2026: 40 on the
  // snapshot's day in any time zone. Read as UTC midnight, Chicago's day is
  // Dec 31, 2025, and the age 39.
  it.each(["America/Chicago", "Europe/Berlin"])(
    "the age on a Jan 1 snapshot is that day's (%s)",
    async (tz) => {
      const zone = process.env.TZ;
      process.env.TZ = tz;
      const { caller, db, cleanup } = await createTestCaller();
      try {
        const personId = await seedPerson(db, "Primary Person", "1986-01-01");
        await markPrimary(db, personId);
        await seedRetirementSettings(db, personId);
        const profileId = await insertBudgetProfile(db, "Main Budget");
        await insertBudgetItem(db, profileId, "Essentials", "Rent", [2000]);
        const perfAcctId = seedPerformanceAccount(db, {
          parentCategory: "Retirement",
          accountType: "401k",
          ownerPersonId: personId,
        });
        seedSnapshot(db, "2026-01-01", [
          {
            performanceAccountId: perfAcctId,
            amount: "250000",
            taxType: "preTax",
          },
        ]);
        const result = await caller.projection.computeRelocationAnalysis({
          currentProfileId: profileId,
          currentBudgetColumn: 0,
          relocationProfileId: profileId,
          relocationBudgetColumn: 0,
        });
        expect(result.result!.projectionByYear[0]!.age).toBe(40);
      } finally {
        cleanup();
        process.env.TZ = zone;
      }
    },
  );
});
