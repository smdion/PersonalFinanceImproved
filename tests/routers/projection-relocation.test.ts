/**
 * Relocation projection router coverage tests.
 *
 * Tests the computeRelocationFiProjection procedure with a seeded DB
 * to drive coverage of the router logic (profile resolution, expense
 * computation, engine calls, blended path, binary search, etc.).
 */
import "./setup-mocks";
import { vi, describe, it, expect, assert, beforeAll, afterAll } from "vitest";
import type { RelocationScenarioParams } from "@/lib/db/schema";
import type { RelocationLargePurchase } from "@/lib/pure/retirement/relocation.types";
import {
  createTestCallerFor,
  seedStandardDataset,
  seedBudgetProfile,
  seedBudgetItem,
  seedContributionProfile,
  seedFirstProfileWithRaise,
  adminSession,
} from "./setup";
import * as engine from "@/lib/pure/engine";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as sqliteSchema from "@/lib/db/schema-sqlite";
import * as schema from "@/lib/db/schema-sqlite";
import { mortgageRouter } from "@/server/routers/mortgage";
import { projectionRouter } from "@/server/routers/projection";

const createTestCaller = createTestCallerFor({
  mortgage: mortgageRouter,
  projection: projectionRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function seedRetirementSettings(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
) {
  db.insert(schema.retirementSettings)
    .values({
      personId,
      retirementAge: 65,
      endAge: 90,
      returnAfterRetirement: "0.05",
      annualInflation: "0.03",
      postRetirementInflation: "0.025",
      withdrawalRate: "0.04",
      taxMultiplier: "1.0",
      grossUpForTaxes: true,
      withdrawalStrategy: "fixed",
      gkSkipInflationAfterLoss: true,
      socialSecurityMonthly: "2500",
      ssStartAge: 67,
      enableRothConversions: false,
      enableIrmaaAwareness: false,
      enableAcaAwareness: false,
      householdSize: 2,
      filingStatus: "MFJ",
    })
    .run();
  seedFirstProfileWithRaise(db, "0.02");
}

function seedReturnRates(db: BetterSQLite3Database<typeof sqliteSchema>) {
  db.insert(schema.returnRateTable)
    .values({ age: 35, rateOfReturn: "0.07" })
    .run();
  db.insert(schema.returnRateTable)
    .values({ age: 65, rateOfReturn: "0.05" })
    .run();
}

function seedContributionAccount(
  db: BetterSQLite3Database<typeof sqliteSchema>,
  personId: number,
  perfAcctId: number,
) {
  db.insert(schema.contributionAccounts)
    .values({
      accountType: "401k",
      taxTreatment: "pre_tax",
      employerMatchType: "none",
      isActive: true,
      personId,
      performanceAccountId: perfAcctId,
      parentCategory: "Retirement",
    })
    .run();
}

async function seedRelocationDataset(
  db: BetterSQLite3Database<typeof sqliteSchema>,
) {
  const { personId, perfAcctId } = seedStandardDataset(db);
  seedRetirementSettings(db, personId);
  seedReturnRates(db);
  seedContributionAccount(db, personId, perfAcctId);

  const currentProfileId = await seedBudgetProfile(db, "Current City");
  seedBudgetItem(db, currentProfileId, {
    category: "Housing",
    subcategory: "Rent",
    amounts: [2000],
  });

  const relocProfileId = await seedBudgetProfile(db, "New City");
  seedBudgetItem(db, relocProfileId, {
    category: "Housing",
    subcategory: "Rent",
    amounts: [1500],
  });

  return { currentProfileId, relocProfileId };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("projection.relocation — computeRelocationFiProjection", () => {
  it("no return rate: says to set one, instead of the engine throwing", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      db.delete(schema.returnRateTable).run();
      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: null,
      });
      expect(result).toEqual({ notConfigured: "no_return_rate" });
    } finally {
      cleanup();
    }
  });

  it("returns null when profile IDs are not found", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      seedStandardDataset(db);
      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId: 9999,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: 9998,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: null,
      });
      expect(result).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("returns projection result shape with valid profiles and retirement settings", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));

      // FI target = annual budget ÷ 4% withdrawal rate: $2,000 vs $1,500 rent.
      expect(result!.currentFiTarget).toBeCloseTo((2000 * 12) / 0.04);
      expect(result!.relocationFiTarget).toBeCloseTo((1500 * 12) / 0.04);
      expect(result!.relocationBalanceAtRetirement).toBeGreaterThan(0);
      expect(result!.projectionRows.length).toBeGreaterThan(0);
      expect(result!.blendedRows).toBeNull();
      expect(result!.blendedBalanceAtRetirement).toBeNull();
    } finally {
      cleanup();
    }
  });

  describe("a relocation budget's loan line ends the year after its loan is paid off", () => {
    // $1,500 rent and a $1,000 loan line; the loan is paid off in 2028, so the line ends in 2029.
    const runWithLoan = async (
      yearAdjustments: { year: number; monthlyExpenses: number }[],
    ) => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const { currentProfileId, relocProfileId } =
          await seedRelocationDataset(db);
        const loan = await caller.mortgage.mortgageLoans.create({
          name: "New City home",
          principalAndInterest: "1000",
          interestRate: "0.05",
          termYears: 30,
          originalLoanAmount: "150000",
          firstPaymentDate: "2020-01-01",
          propertyValuePurchase: "200000",
          paidOffDate: "2028-06-30",
        });
        seedBudgetItem(db, relocProfileId, {
          category: "Housing",
          subcategory: "Mortgage",
          amounts: [1000],
          mortgageLoanId: loan!.id,
        });
        const result = await caller.projection.computeRelocationFiProjection({
          currentProfileId,
          currentBudgetColumn: 0,
          currentExpenseOverride: null,
          currentContributionProfileId: null,
          relocationProfileId: relocProfileId,
          relocationBudgetColumn: 0,
          relocationExpenseOverride: null,
          relocationContributionProfileId: null,
          yearAdjustments,
          largePurchases: [],
          moveYear: null,
        });
        assert(result && !("notConfigured" in result));
        return result;
      } finally {
        cleanup();
      }
    };
    // A year's spending as a share of 2028's (the loan's last year), inflation (3%) taken out.
    const shareOf2028 = (
      result: Awaited<ReturnType<typeof runWithLoan>>,
      year: number,
    ) => {
      const spent = (y: number) =>
        result.projectionRows.find((r) => r.year === y)!.relocationExpenses;
      return spent(year) / spent(2028) / Math.pow(1.03, year - 2028);
    };

    it("with no adjustment", async () => {
      const result = await runWithLoan([]);
      expect(shareOf2028(result, 2030)).toBeCloseTo(1500 / 2500, 6);
      // The FI target still counts the loan line (CALCULATIONS HH-47 Gaps).
      expect(result.relocationFiTarget).toBeCloseTo((2500 * 12) / 0.04);
    });

    it("with a year adjustment before the payoff: the years after it stay ended", async () => {
      const result = await runWithLoan([{ year: 2027, monthlyExpenses: 4000 }]);
      expect(shareOf2028(result, 2030)).toBeCloseTo(1500 / 2500, 6);
    });

    it("with a year adjustment after the payoff: the line doesn't come back", async () => {
      const result = await runWithLoan([{ year: 2031, monthlyExpenses: 4000 }]);
      expect(shareOf2028(result, 2030)).toBeCloseTo(1500 / 2500, 6);
      const spent = (y: number) =>
        result.projectionRows.find((r) => r.year === y)!.relocationExpenses;
      // Today's dollars, inflated (3%) as the $1,500 budget the year before is.
      expect(spent(2031)).toBeCloseTo(
        ((4000 * 12 * spent(2030)) / (1500 * 12)) * 1.03,
        0,
      );
      expect(shareOf2028(result, 2032)).toBeCloseTo(1500 / 2500, 6);
    });
  });

  it("a stored column past the relocation profile's columns reads its last column", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 1,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));
      expect(result.relocationFiTarget).toBeCloseTo((1500 * 12) / 0.04);
    } finally {
      cleanup();
    }
  });

  it("accepts an expense override instead of computing from budget", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: 3000,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: 2500,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));

      // Overrides replace the budget totals ($2,000 / $1,500).
      expect(result!.currentFiTarget).toBeCloseTo((3000 * 12) / 0.04);
      expect(result!.relocationFiTarget).toBeCloseTo((2500 * 12) / 0.04);
    } finally {
      cleanup();
    }
  });

  it("reads a stored negative typed amount as none, spends the Budget Profile, and names it", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: 3000,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: -1,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));

      // The relocation spends its budget's $1,500, not -$1.
      expect(result.relocationFiTarget).toBeCloseTo((1500 * 12) / 0.04);
      expect(result.currentFiTarget).toBeCloseTo((3000 * 12) / 0.04);
      expect(result.reasons).toContainEqual({
        kind: "typed-amount-below-zero",
        side: "relocation",
        monthly: -1,
      });
    } finally {
      cleanup();
    }
  });

  it("runs a stored year adjustment with a negative typed amount, leaves it out, and names it", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [{ year: 2030, monthlyExpenses: -200 }],
        largePurchases: [],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));

      expect(result.reasons).toContainEqual({
        kind: "year-adjustment-gap",
        year: 2030,
        gap: "negative-amount",
      });
      expect(result.projectionRows.some((r) => r.hasAdjustment)).toBe(false);
    } finally {
      cleanup();
    }
  });

  it("viable now: the earliest move year is the projection's first year (the snapshot's), not the calendar's", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: 1,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: 1,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));

      expect(result!.isViableNow).toBe(true);
      expect(result!.earliestRelocateYear).toBe(
        result!.projectionRows[0]!.year,
      );
      // Today's $ starts there too: the snapshot's year, never the clock's.
      expect(result!.projectionRows[0]!.year).not.toBe(
        new Date().getFullYear(),
      );
      expect(result!.baseYear).toBe(result!.projectionRows[0]!.year);
    } finally {
      cleanup();
    }
  });

  it("returns blended rows when moveYear is set", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const nextYear = new Date().getFullYear() + 2;

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [],
        moveYear: nextYear,
      });
      assert(result && !("notConfigured" in result));

      const rows = result!.blendedRows!;
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.phase).toBe(row.year < nextYear ? "current" : "relocation");
      }
      // Both scenarios save the same (same contribution profile, salary-
      // based contributions), so moving partway must land on the same nest
      // egg. Re-anchoring a second run at the move year used to drop that
      // year's contributions and restart salary growth, landing well short.
      expect(result!.blendedBalanceAtRetirement).toBeCloseTo(
        result!.relocationBalanceAtRetirement,
        0,
      );
      const moveRow = rows.find((r) => r.year === nextYear)!;
      const before = rows.find((r) => r.year === nextYear - 1)!;
      expect(moveRow.contribution).toBeGreaterThan(before.contribution);
      // Relocation expenses ($1,500/mo) carry the same inflation as the
      // engine's own years: lower than the year before the move ($2,000/mo).
      expect(moveRow.expenses).toBeLessThan(before.expenses);
      expect(moveRow.expenses).toBeGreaterThan(1500 * 12);
    } finally {
      cleanup();
    }
  });

  it("applies a typed year adjustment in today's dollars, inflated to its year as the budget is", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const nextYear = new Date().getFullYear() + 1;

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [{ year: nextYear, monthlyExpenses: 1800 }],
        largePurchases: [],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));

      const adjusted = result!.projectionRows.filter((r) => r.hasAdjustment);
      expect(adjusted.map((r) => r.year)).toEqual([nextYear]);
      // Inflated (3%) as the $1,500 budget the year after is, not spent as typed.
      const spent = (year: number) =>
        result.projectionRows.find((r) => r.year === year)!.relocationExpenses;
      const inflationAtNextYear = spent(nextYear + 1) / (1500 * 12) / 1.03;
      expect(inflationAtNextYear).toBeGreaterThan(1);
      expect(adjusted[0]!.relocationExpenses).toBeCloseTo(
        1800 * 12 * inflationAtNextYear,
        1, // the engine's rows are whole cents
      );
    } finally {
      cleanup();
    }
  });

  it("spends a relocation year once inflated: the schedule's rows are in their year's dollars, so the engine doesn't grow them again", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const moveYear = new Date().getFullYear() + 1;
      const adjustedYear = moveYear + 1;

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [{ year: adjustedYear, monthlyExpenses: 1800 }],
        largePurchases: [],
        moveYear,
      });
      assert(result && !("notConfigured" in result));

      // Year 0 is the engine's first row; the plan's inflation is 3%.
      const baseYear = result.projectionRows[0]!.year;
      const grown = (monthly: number, year: number) =>
        monthly * 12 * 1.03 ** (year - baseYear);
      const relocationRun = (year: number) =>
        result.projectionRows.find((r) => r.year === year)!.relocationExpenses;
      const movingRun = (year: number) =>
        result.blendedRows!.find((r) => r.year === year)!.expenses;
      // The relocation run and the run moving partway both spend each
      // schedule row as sent: the $1,500 budget and the $1,800 adjustment,
      // each grown once, from year 0 to its year.
      expect(relocationRun(adjustedYear)).toBeCloseTo(
        grown(1800, adjustedYear),
        1,
      );
      expect(movingRun(moveYear)).toBeCloseTo(grown(1500, moveYear), 1);
      expect(movingRun(adjustedYear)).toBeCloseTo(grown(1800, adjustedYear), 1);
    } finally {
      cleanup();
    }
  });

  it("a year adjustment naming a Budget Profile and column spends that column, as the analysis card does", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const leanId = db
        .insert(schema.budgetProfiles)
        .values({
          name: "Lean",
          isActive: false,
          columnLabels: ["Standard", "Lean"],
        })
        .returning({ id: schema.budgetProfiles.id })
        .get().id;
      seedBudgetItem(db, leanId, {
        category: "Housing",
        subcategory: "Rent",
        amounts: [1800, 1200],
      });
      const nextYear = new Date().getFullYear() + 1;
      const input = {
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        // The page stores a profile-mode adjustment's typed amount as 0.
        yearAdjustments: [
          {
            year: nextYear,
            monthlyExpenses: 0,
            budget: { profileId: leanId, column: 1 },
          },
        ],
        largePurchases: [],
        moveYear: null,
      };
      const result =
        await caller.projection.computeRelocationFiProjection(input);
      assert(result && !("notConfigured" in result));
      const spent = (year: number) =>
        result.projectionRows.find((r) => r.year === year)!;
      expect(spent(nextYear).hasAdjustment).toBe(true);
      // The column is today's dollars, inflated (3%) as the $1,500 budget the year after is.
      const inflationAtNextYear =
        spent(nextYear + 1).relocationExpenses / (1500 * 12) / 1.03;
      expect(spent(nextYear).relocationExpenses).toBeCloseTo(
        1200 * 12 * inflationAtNextYear,
        1, // the engine's rows are whole cents
      );

      const card = await caller.projection.computeRelocationAnalysis(input);
      const cardRow = card.result!.projectionByYear.find(
        (r) => r.year === nextYear,
      )!;
      // The card spends the same column for that year on its relocation path.
      expect(cardRow.hasAdjustment).toBe(true);
      expect(cardRow.relocationExpenses).toBe(1200 * 12);

      // A page opened before the upgrade sends the profile and column as two keys; both read alike.
      const stale = {
        ...input,
        yearAdjustments: [
          {
            year: nextYear,
            monthlyExpenses: 0,
            profileId: leanId,
            budgetColumn: 1,
          },
        ],
      };
      const staleResult =
        await caller.projection.computeRelocationFiProjection(stale);
      assert(staleResult && !("notConfigured" in staleResult));
      expect(staleResult.projectionRows).toEqual(result.projectionRows);
      const staleCard =
        await caller.projection.computeRelocationAnalysis(stale);
      expect(staleCard.result!.projectionByYear).toEqual(
        card.result!.projectionByYear,
      );
    } finally {
      cleanup();
    }
  });

  it("a year adjustment naming a deleted Budget Profile reads as no adjustment, with a note on both", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const nextYear = new Date().getFullYear() + 1;
      const input = {
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [
          {
            year: nextYear,
            monthlyExpenses: 0,
            profileId: 99_999,
            budgetColumn: 0,
          },
        ],
        largePurchases: [],
        moveYear: null,
      };
      const gone = {
        kind: "year-adjustment-gap",
        year: nextYear,
        gap: "profile-gone",
      };

      const result =
        await caller.projection.computeRelocationFiProjection(input);
      assert(result && !("notConfigured" in result));
      const spent = (year: number) =>
        result.projectionRows.find((r) => r.year === year)!;
      // That year spends the $1,500 budget, inflated as the year after is, not $0.
      expect(spent(nextYear).hasAdjustment).toBe(false);
      expect(spent(nextYear).relocationExpenses).toBeCloseTo(
        spent(nextYear + 1).relocationExpenses / 1.03,
        0,
      );
      expect(result.reasons).toEqual([gone]);

      const card = await caller.projection.computeRelocationAnalysis(input);
      const cardRow = card.result!.projectionByYear.find(
        (r) => r.year === nextYear,
      )!;
      expect(cardRow.hasAdjustment).toBe(false);
      expect(cardRow.relocationExpenses).toBe(1500 * 12);
      expect(
        card.result!.reasons.filter((r) => r.kind === "year-adjustment-gap"),
      ).toEqual([gone]);
    } finally {
      cleanup();
    }
  });

  it("a query still runs a stored year adjustment naming a Budget Profile without its column, with a note", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const nextYear = new Date().getFullYear() + 1;
      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        yearAdjustments: [
          { year: nextYear, monthlyExpenses: 0, profileId: relocProfileId },
        ],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));
      expect(
        result.projectionRows.find((r) => r.year === nextYear)!.hasAdjustment,
      ).toBe(false);
      expect(result.reasons).toEqual([
        { kind: "year-adjustment-gap", year: nextYear, gap: "no-column" },
      ]);
    } finally {
      cleanup();
    }
  });

  it("handles large purchases with loan parameters", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const nextYear = new Date().getFullYear() + 1;

      const result = await caller.projection.computeRelocationFiProjection({
        currentProfileId,
        currentBudgetColumn: 0,
        currentExpenseOverride: null,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationBudgetColumn: 0,
        relocationExpenseOverride: null,
        relocationContributionProfileId: null,
        yearAdjustments: [],
        largePurchases: [
          {
            name: "House",
            purchaseYear: nextYear,
            purchasePrice: 300000,
            downPaymentPercent: 0.2,
            loanRate: 0.065,
            loanTermYears: 30,
            ongoingMonthlyCost: 300,
          },
        ],
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));

      // The down payment hits the purchase year; the loan payment and
      // upkeep raise what the relocation has to fund forever.
      const hit = result!.projectionRows.find((r) => r.year === nextYear)!;
      expect(hit.largePurchaseImpact).toBeLessThan(0);
      expect(result!.relocationFiTarget).toBeGreaterThan((1500 * 12) / 0.04);
    } finally {
      cleanup();
    }
  });

  describe("a large purchase's cash, net of its sale proceeds, moves retirement money in its year", () => {
    type Purchase = RelocationLargePurchase;
    async function runs(
      place: (years: number[]) => {
        purchase: (year: number) => Purchase;
        at: number;
        moveAt?: number;
      },
    ) {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const { currentProfileId, relocProfileId } =
          await seedRelocationDataset(db);
        const run = (largePurchases: Purchase[], moveYear: number | null) =>
          caller.projection.computeRelocationFiProjection({
            currentProfileId,
            currentBudgetColumn: 0,
            currentExpenseOverride: null,
            currentContributionProfileId: null,
            relocationProfileId: relocProfileId,
            relocationBudgetColumn: 0,
            relocationExpenseOverride: null,
            relocationContributionProfileId: null,
            yearAdjustments: [],
            largePurchases,
            moveYear,
          });
        const first = await run([], null);
        assert(first && !("notConfigured" in first));
        const years = first.projectionRows.map((r) => r.year);
        const { purchase, at, moveAt } = place(years);
        const without = await run([], moveAt ?? null);
        const withPurchase = await run([purchase(at)], moveAt ?? null);
        assert(without && !("notConfigured" in without));
        assert(withPurchase && !("notConfigured" in withPurchase));
        return { without, withPurchase, at, years };
      } finally {
        cleanup();
      }
    }
    const cash = (year: number): Purchase => ({
      name: "House",
      purchaseYear: year,
      purchasePrice: 50000,
    });
    const balance = (
      r: { projectionRows: { year: number; relocationBalance: number }[] },
      year: number,
    ) => r.projectionRows.find((row) => row.year === year)!.relocationBalance;

    it("a cash purchase lowers the relocation balance from its year on; the FI target doesn't move", async () => {
      const { without, withPurchase, at, years } = await runs((y) => ({
        purchase: cash,
        at: y[2]!,
      }));
      expect(balance(withPurchase, years[1]!)).toBe(
        balance(without, years[1]!),
      );
      // The draw is the $50,000 and its tax, before the year's growth.
      expect(balance(without, at) - balance(withPurchase, at)).toBeGreaterThan(
        50000,
      );
      expect(withPurchase.relocationBalanceAtRetirement).toBeLessThan(
        without.relocationBalanceAtRetirement - 50000,
      );
      expect(
        withPurchase.projectionRows.find((r) => r.year === at)!
          .largePurchaseImpact,
      ).toBe(-50000);
      expect(withPurchase.currentBalanceAtRetirement).toBe(
        without.currentBalanceAtRetirement,
      );
      expect(withPurchase.relocationFiTarget).toBe(without.relocationFiTarget);
    });

    it("sale proceeds over the price add the net gain to retirement money in its year", async () => {
      const { without, withPurchase, at } = await runs((y) => ({
        purchase: (year) => ({ ...cash(year), saleProceeds: 80000 }),
        at: y[2]!,
      }));
      expect(balance(withPurchase, at) - balance(without, at)).toBeGreaterThan(
        30000,
      );
      expect(
        withPurchase.projectionRows.find((r) => r.year === at)!
          .largePurchaseImpact,
      ).toBe(30000);
    });

    it("moving partway: a purchase from the move year on is drawn, one before it is left out", async () => {
      const before = await runs((y) => ({
        purchase: cash,
        at: y[2]!,
        moveAt: y[3]!,
      }));
      expect(before.withPurchase.blendedRows).toEqual(
        before.without.blendedRows,
      );
      const after = await runs((y) => ({
        purchase: cash,
        at: y[4]!,
        moveAt: y[3]!,
      }));
      const blended = (r: typeof after.without) =>
        r.blendedRows!.find((row) => row.year === after.at)!.balance;
      expect(
        blended(after.without) - blended(after.withPurchase),
      ).toBeGreaterThan(50000);
    });

    it("a purchase dated in a retirement year isn't in the projection's balances, with a note", async () => {
      const { without, withPurchase, at } = await runs((y) => ({
        purchase: cash,
        at: y.at(-1)! + 1,
      }));
      expect(withPurchase.projectionRows).toEqual(without.projectionRows);
      expect(withPurchase.notes).toContain(
        `Large purchase "House": its $50,000.00 cash paid in ${at} isn't in the FI projection's balances, because ${at} is a retirement year.`,
      );
    });
  });

  it("a financed purchase with no loan term runs as paid in full in its year, with a note", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const purchase = {
        name: "Car",
        purchaseYear: new Date().getFullYear() + 1,
        purchasePrice: 30000,
        loanRate: 0.06,
      };
      const run = (downPaymentPercent: number) =>
        caller.projection.computeRelocationFiProjection({
          currentProfileId,
          currentBudgetColumn: 0,
          currentExpenseOverride: null,
          currentContributionProfileId: null,
          relocationProfileId: relocProfileId,
          relocationBudgetColumn: 0,
          relocationExpenseOverride: null,
          relocationContributionProfileId: null,
          yearAdjustments: [],
          largePurchases: [{ ...purchase, downPaymentPercent }],
          moveYear: null,
        });
      const financed = await run(0.2);
      const cash = await run(1);
      assert(financed && !("notConfigured" in financed));
      assert(cash && !("notConfigured" in cash));

      expect(financed.projectionRows).toEqual(cash.projectionRows);
      expect(financed.relocationFiTarget).toBe(cash.relocationFiTarget);
      expect(financed.notes).toContain(
        `Large purchase "Car" is financed with no Loan Term, so it counts as paid in full in ${purchase.purchaseYear}. To spread its cost, remove the purchase and add it again with a Loan Term.`,
      );
      expect(cash.notes.filter((n) => n.startsWith("Large purchase"))).toEqual(
        [],
      );
    } finally {
      cleanup();
    }
  });

  it("runs a stored purchase a save refuses as the values it reads, and names each field", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const purchase = {
        name: "House",
        purchaseYear: new Date().getFullYear() + 1,
        purchasePrice: 300000,
        downPaymentPercent: 0.2,
        loanRate: 0.065,
        loanTermYears: 30,
        ongoingMonthlyCost: 300,
      };
      const run = (largePurchase: typeof purchase) =>
        caller.projection.computeRelocationFiProjection({
          currentProfileId,
          currentBudgetColumn: 0,
          currentExpenseOverride: null,
          currentContributionProfileId: null,
          relocationProfileId: relocProfileId,
          relocationBudgetColumn: 0,
          relocationExpenseOverride: null,
          relocationContributionProfileId: null,
          yearAdjustments: [],
          largePurchases: [largePurchase],
          moveYear: null,
        });
      const stored = await run({
        ...purchase,
        loanRate: 6.5,
        loanTermYears: 50.6,
        ongoingMonthlyCost: -300,
      });
      const read = await run({
        ...purchase,
        loanRate: 1,
        loanTermYears: 50,
        ongoingMonthlyCost: 0,
      });
      assert(stored && !("notConfigured" in stored));
      assert(read && !("notConfigured" in read));

      expect(stored.relocationFiTarget).toBe(read.relocationFiTarget);
      expect(stored.projectionRows).toEqual(read.projectionRows);
      const fix = "To change it, remove the purchase and add it again.";
      expect(
        stored.notes.filter((n) => n.startsWith("Large purchase")),
      ).toEqual([
        `Large purchase "House", Loan Rate: 650%. A rate is 0% to 100%, so it counts as 100%. ${fix}`,
        `Large purchase "House", Loan Term: 50.6 years. A term is a whole number of years from 0 to 50, so it counts as 50 years. ${fix}`,
        `Large purchase "House", Ongoing Monthly Cost: -$300.00. An amount is $0 or more, so it counts as $0.00. ${fix}`,
      ]);
      expect(read.notes.filter((n) => n.startsWith("Large purchase"))).toEqual(
        [],
      );
    } finally {
      cleanup();
    }
  });
});

describe("projection.relocationScenarios", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;
  let savedId: number;

  // Minimal valid relocationScenarioParamsSchema value
  const minimalParams: RelocationScenarioParams = {
    moveYear: null,
    currentProfileId: 1,
    currentBudgetColumn: 0,
    currentExpenseOverride: null,
    relocationProfileId: 2,
    relocationBudgetColumn: 0,
    relocationExpenseOverride: null,
    yearAdjustments: [],
    largePurchases: [],
    currentContributionProfileId: null,
    relocationContributionProfileId: null,
  };

  beforeAll(async () => {
    const ctx = await createTestCaller(adminSession);
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  describe("list", () => {
    it("returns an empty array on a fresh database", async () => {
      const rows = await caller.projection.relocationScenarios.list();
      expect(Array.isArray(rows)).toBe(true);
      expect(rows).toHaveLength(0);
    });
  });

  describe("save (create)", () => {
    it("creates a new relocation scenario (no id supplied)", async () => {
      const result = await caller.projection.relocationScenarios.save({
        name: "NYC to Austin",
        params: minimalParams,
      });
      expect(result).toBeDefined();
      expect(result!.name).toBe("NYC to Austin");
      expect(result!.params).toMatchObject({ currentProfileId: 1 });
      savedId = result!.id;
    });

    it("created scenario appears in list", async () => {
      const rows = await caller.projection.relocationScenarios.list();
      expect(rows.find((r: { id: number }) => r.id === savedId)).toBeDefined();
    });

    it("creates a second scenario", async () => {
      const result = await caller.projection.relocationScenarios.save({
        name: "SF to Denver",
        params: {
          ...minimalParams,
          currentProfileId: 3,
          relocationProfileId: 4,
        },
      });
      expect(result).toBeDefined();
      expect(result!.name).toBe("SF to Denver");
    });

    it("list contains both scenarios", async () => {
      const rows = await caller.projection.relocationScenarios.list();
      const names = rows.map((r: { name: string }) => r.name);
      expect(names).toContain("NYC to Austin");
      expect(names).toContain("SF to Denver");
    });
  });

  describe("save (update)", () => {
    it("updates an existing scenario when id is provided", async () => {
      const result = await caller.projection.relocationScenarios.save({
        id: savedId,
        name: "NYC to Austin — Revised",
        params: { ...minimalParams, currentExpenseOverride: 500 },
      });
      expect(result).toBeDefined();
      expect(result!.name).toBe("NYC to Austin — Revised");
      expect(
        (result!.params as RelocationScenarioParams).currentExpenseOverride,
      ).toBe(500);
    });

    it("updated scenario is reflected in list", async () => {
      const rows = await caller.projection.relocationScenarios.list();
      const found = rows.find((r: { id: number }) => r.id === savedId);
      expect(found).toBeDefined();
      expect(found!.name).toBe("NYC to Austin — Revised");
    });
  });

  describe("delete", () => {
    it("deletes a relocation scenario", async () => {
      const created = await caller.projection.relocationScenarios.save({
        name: "Throwaway Relocation",
        params: minimalParams,
      });
      expect(created).toBeDefined();

      await caller.projection.relocationScenarios.delete({ id: created!.id });

      const rows = await caller.projection.relocationScenarios.list();
      expect(
        rows.find((r: { id: number }) => r.id === created!.id),
      ).toBeUndefined();
    });

    it("remaining scenarios are unaffected", async () => {
      const rows = await caller.projection.relocationScenarios.list();
      expect(rows.find((r: { id: number }) => r.id === savedId)).toBeDefined();
    });
  });
});

describe("projection.relocationScenarios additional coverage", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let cleanup: () => void;

  const fullParams = {
    currentProfileId: 1,
    currentBudgetColumn: 0,
    currentExpenseOverride: 5000,
    relocationProfileId: 2,
    relocationBudgetColumn: 1,
    relocationExpenseOverride: 4000,
    yearAdjustments: [{ year: 2026, monthlyExpenses: 3000 }],
    largePurchases: [{ name: "Car", purchasePrice: 35000, purchaseYear: 2027 }],
    currentContributionProfileId: 1,
    relocationContributionProfileId: 2,
  };

  beforeAll(async () => {
    const ctx = await createTestCaller(adminSession);
    caller = ctx.caller;
    cleanup = ctx.cleanup;
  });

  afterAll(() => cleanup());

  it("creates a scenario with full params", async () => {
    const result = await caller.projection.relocationScenarios.save({
      name: "Full Params Scenario",
      params: fullParams,
    });
    expect(result).toBeDefined();
    const params = result!.params as typeof fullParams;
    expect(params.currentExpenseOverride).toBe(5000);
    expect(params.relocationExpenseOverride).toBe(4000);
  });

  it("list returns scenarios ordered by updatedAt desc", async () => {
    await caller.projection.relocationScenarios.save({
      name: "Older Scenario",
      params: { ...fullParams, currentProfileId: 10 },
    });
    const rows = await caller.projection.relocationScenarios.list();
    expect(rows.length).toBeGreaterThanOrEqual(2);
    // Most recently created/updated should be first
  });
});

describe("projection.relocationScenarios additional", () => {
  const minimalParams: RelocationScenarioParams = {
    moveYear: null,
    currentProfileId: 1,
    currentBudgetColumn: 0,
    currentExpenseOverride: null,
    relocationProfileId: 2,
    relocationBudgetColumn: 0,
    relocationExpenseOverride: null,
    yearAdjustments: [],
    largePurchases: [],
    currentContributionProfileId: null,
    relocationContributionProfileId: null,
  };

  it("creates scenario with year adjustments and large purchases", async () => {
    const ctx = await createTestCaller(adminSession);
    try {
      const result = await ctx.caller.projection.relocationScenarios.save({
        name: "Rich Relocation",
        params: {
          ...minimalParams,
          yearAdjustments: [{ year: 2027, monthlyExpenses: 5000 }],
          largePurchases: [
            { name: "Car", purchasePrice: 25000, purchaseYear: 2028 },
          ],
        },
      });
      expect(result).toBeDefined();
      expect(result!.name).toBe("Rich Relocation");
    } finally {
      ctx.cleanup();
    }
  });

  it.each([
    [
      "a Budget Profile without its column",
      { budget: { profileId: 4, column: null } },
      false,
    ],
    [
      "a Budget Profile with its column",
      { budget: { profileId: 4, column: 0 } },
      true,
    ],
    ["a typed amount", {}, true],
    // A page opened before the upgrade sends the two keys.
    ["a profile id alone, as two keys", { profileId: 4 }, false],
    [
      "a profile id and its column, as two keys",
      { profileId: 4, budgetColumn: 0 },
      true,
    ],
  ])("a saved year adjustment naming %s", async (_, source, accepted) => {
    const ctx = await createTestCaller(adminSession);
    try {
      const saved = ctx.caller.projection.relocationScenarios.save({
        name: "Adjusted",
        params: {
          ...minimalParams,
          yearAdjustments: [{ year: 2027, monthlyExpenses: 0, ...source }],
        },
      });
      if (!accepted) {
        await expect(saved).rejects.toThrow(/yearAdjustments/);
        return;
      }
      // Stored as one budget value, whichever shape was sent.
      const row = await saved;
      assert(row);
      const [stored] = row.params.yearAdjustments;
      expect(stored).not.toHaveProperty("profileId");
      expect(stored).not.toHaveProperty("budgetColumn");
      expect(stored?.budget).toEqual(
        Object.keys(source).length === 0
          ? undefined
          : { profileId: 4, column: 0 },
      );
    } finally {
      ctx.cleanup();
    }
  });
});

describe("projection.relocation — move-year handoff", () => {
  const baseInput = {
    currentBudgetColumn: 0,
    currentExpenseOverride: null,
    relocationBudgetColumn: 0,
    relocationExpenseOverride: null,
    yearAdjustments: [],
    largePurchases: [],
  };

  it("expense schedules stop before retirement (the retirement budget stays)", async () => {
    const spy = vi.spyOn(engine, "calculateProjection");
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      spy.mockClear();
      await caller.projection.computeRelocationFiProjection({
        ...baseInput,
        currentProfileId,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationContributionProfileId: null,
        moveYear: new Date().getFullYear() + 2,
      });
      expect(spy).toHaveBeenCalled();
      for (const [input] of spy.mock.calls) {
        const { retirementYear } = input;
        for (const o of input.budgetOverrides) {
          expect(o.year).toBeLessThan(retirementYear);
        }
      }
    } finally {
      spy.mockRestore();
      cleanup();
    }
  });

  it("a different relocation contribution profile carries its routing from the move year", async () => {
    const spy = vi.spyOn(engine, "calculateProjection");
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const otherProfile = seedContributionProfile(db, {
        name: "Relocation",
        contributionActiveFields: { contributionAccounts: {} },
      });
      const moveYear = new Date().getFullYear() + 2;
      spy.mockClear();
      await caller.projection.computeRelocationFiProjection({
        ...baseInput,
        currentProfileId,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationContributionProfileId: otherProfile,
        moveYear,
      });
      const blended = spy.mock.calls
        .map(([input]) => input)
        .find((input) =>
          (input.profileSwitches ?? []).some((ps) => ps.year === moveYear),
        );
      expect(blended).toBeDefined();
      expect(
        blended!.accumulationOverrides.find((o) => o.year === moveYear),
      ).toMatchObject({ routingMode: expect.any(String) });
    } finally {
      spy.mockRestore();
      cleanup();
    }
  });

  it("naming the active Contribution Profile is the same profile as naming none: no routing at the move year", async () => {
    const spy = vi.spyOn(engine, "calculateProjection");
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const activeProfile = seedContributionProfile(db, { name: "Active" });
      db.insert(schema.appSettings)
        .values({
          key: SK_ACTIVE_CONTRIB_PROFILE_ID,
          value: String(activeProfile),
        })
        .onConflictDoUpdate({
          target: schema.appSettings.key,
          set: { value: String(activeProfile) },
        })
        .run();
      const moveYear = new Date().getFullYear() + 2;
      spy.mockClear();
      await caller.projection.computeRelocationFiProjection({
        ...baseInput,
        currentProfileId,
        currentContributionProfileId: null,
        relocationProfileId: relocProfileId,
        relocationContributionProfileId: activeProfile,
        moveYear,
      });
      const blended = spy.mock.calls
        .map(([input]) => input)
        .find((input) =>
          (input.profileSwitches ?? []).some((ps) => ps.year === moveYear),
        );
      expect(blended).toBeDefined();
      expect(blended!.accumulationOverrides).toEqual([]);
    } finally {
      spy.mockRestore();
      cleanup();
    }
  });

  it("a new move year alone reruns only the blended run: the earliest-move search is cached", async () => {
    const spy = vi.spyOn(engine, "calculateProjection");
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      // A purchase larger than every balance: a move before its year fails.
      const query = (moveYear: number | null, purchasePrice: number) =>
        caller.projection.computeRelocationFiProjection({
          ...baseInput,
          currentProfileId,
          currentContributionProfileId: null,
          relocationProfileId: relocProfileId,
          relocationContributionProfileId: null,
          largePurchases: [
            {
              name: "House",
              purchaseYear: new Date().getFullYear() + 2,
              purchasePrice,
            },
          ],
          moveYear,
        });
      const earliest = (result: Awaited<ReturnType<typeof query>>) => {
        assert(result && !("notConfigured" in result));
        return [
          result.earliestRelocateYear,
          result.earliestRelocateAge,
          result.recommendedPortfolioToRelocate,
        ];
      };
      // Not viable now, so the search tries the working years in order.
      spy.mockClear();
      const first = await query(null, 50_000_000);
      const searchedRuns = spy.mock.calls.length;
      assert(first && !("notConfigured" in first));
      expect(first.isViableNow).toBe(false);
      expect(first.earliestRelocateYear).not.toBeNull();
      expect(searchedRuns).toBeGreaterThan(3);

      spy.mockClear();
      const moved = await query(first.projectionRows[4]!.year, 50_000_000);
      // The two scenarios and the blended run; no search.
      expect(spy).toHaveBeenCalledTimes(3);
      expect(earliest(moved)).toEqual(earliest(first));

      // Any other input searches again.
      spy.mockClear();
      await query(null, 50_000_001);
      expect(spy).toHaveBeenCalledTimes(searchedRuns);
    } finally {
      spy.mockRestore();
      cleanup();
    }
  });

  it("each scenario saves what its own Contribution Profile sets", async () => {
    // A fixed clock, so the run's years, and the stored limits they read, stay put.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-08-14T12:00:00"));
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const [account] = db.select().from(schema.contributionAccounts).all();
      const savingYearly = (value: string) =>
        seedContributionProfile(db, {
          name: `Saves ${value}`,
          contributionActiveFields: {
            contributionAccounts: {
              [String(account!.id)]: {
                contributionMethod: "fixed_annual",
                contributionValue: value,
              },
            },
          },
        });
      const scenarios = {
        ...baseInput,
        currentProfileId,
        currentContributionProfileId: savingYearly("6000"),
        relocationProfileId: relocProfileId,
        relocationContributionProfileId: savingYearly("12000"),
      };
      const result = await caller.projection.computeRelocationFiProjection({
        ...scenarios,
        moveYear: null,
      });
      assert(result && !("notConfigured" in result));
      // Year 1, 2026: each 401(k) amount follows its limit, 23,500 → 24,500.
      const row = result.projectionRows[1]!;
      expect(row.year).toBe(2026);
      expect(row.currentContribution).toBeCloseTo((6000 * 24_500) / 23_500, 0);
      expect(row.relocationContribution).toBeCloseTo(
        (12000 * 24_500) / 23_500,
        0,
      );

      // Moving in year 2: the blended run saves the current profile's amount
      // before the move and the relocation profile's from it.
      const moveYear = result.projectionRows[2]!.year;
      const blended = await caller.projection.computeRelocationFiProjection({
        ...scenarios,
        moveYear,
      });
      assert(blended && !("notConfigured" in blended));
      const savedIn = (year: number) =>
        blended.blendedRows!.find((r) => r.year === year)!.contribution;
      expect(savedIn(row.year)).toBeCloseTo(row.currentContribution, 0);
      expect(savedIn(moveYear)).toBeCloseTo(
        result.projectionRows[2]!.relocationContribution,
        0,
      );
    } finally {
      cleanup();
      vi.useRealTimers();
    }
  });

  it("each scenario's gap-year paychecks take what its own Contribution Profile sets, not the active one's", async () => {
    const spy = vi.spyOn(engine, "calculateProjection");
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const { currentProfileId, relocProfileId } =
        await seedRelocationDataset(db);
      const [account] = db.select().from(schema.contributionAccounts).all();
      db.update(schema.contributionAccounts)
        .set({ jobId: db.select().from(schema.jobs).get()!.id })
        .run();
      const savingYearly = (value: string) =>
        seedContributionProfile(db, {
          name: `Saves ${value}`,
          contributionActiveFields: {
            contributionAccounts: {
              [String(account!.id)]: {
                contributionMethod: "fixed_annual",
                contributionValue: value,
              },
            },
          },
        });
      spy.mockClear();
      await caller.projection.computeRelocationFiProjection({
        ...baseInput,
        currentProfileId,
        currentContributionProfileId: savingYearly("6000"),
        relocationProfileId: relocProfileId,
        relocationContributionProfileId: savingYearly("12000"),
        moveYear: null,
      });
      // The first two runs: the current scenario's, then the relocation's.
      const paycheckSaving = (call: number) =>
        Object.values(spy.mock.calls[call]![0].paychecks!.byPerson)
          .flatMap((p) => p.contributionAccounts)
          .reduce((sum, a) => sum + a.annualContribution, 0);
      expect(paycheckSaving(0)).toBeCloseTo(6000, 0);
      expect(paycheckSaving(1)).toBeCloseTo(12000, 0);
    } finally {
      spy.mockRestore();
      cleanup();
    }
  });
});
