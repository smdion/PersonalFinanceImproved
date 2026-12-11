/**
 * `firstDecumulationYearStatedNeed`
 * used to always inflate `decumulationAnnualExpenses` to the first
 * decumulation year's nominal dollars, ignoring a budget override active on
 * that exact year -- coast-fire.ts's `passes()` then compared that
 * pre-override stated need against `retirementYear.projectedExpenses`,
 * which pre-year-setup.ts DOES apply the override to. A household with a
 * year-1 decumulation override could get an apples-to-oranges verdict.
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { capsFromBaseLimits, withCapsAge } from "../../helpers/irs-limit-caps";
import { shippedTaxTables } from "../../helpers/tax-data";
import { makeAccumulationDefaults } from "../fixtures/engine-fixtures";
import { onePerson } from "../../fixtures/engine-people";
import { engineInput, type FixtureInput } from "../fixtures/engine-input";

const AS_OF = new Date("2025-03-07");

function makeInput(overrides: Partial<FixtureInput> = {}): ProjectionInput {
  return engineInput(
    withCapsAge<FixtureInput>({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        accountSplits: {
          "401k": 0.4,
          "403b": 0,
          hsa: 0.1,
          ira: 0.15,
          brokerage: 0.35,
        },
      }),
      decumulationDefaults: {
        withdrawalRate: 0.04,
        withdrawalRoutingMode: "waterfall",
        withdrawalOrder: ["401k", "403b", "ira", "brokerage", "hsa"],
        withdrawalSplits: {
          "401k": 0.35,
          "403b": 0,
          ira: 0.25,
          brokerage: 0.3,
          hsa: 0.1,
        },
        withdrawalTaxPreference: { "401k": "traditional", ira: "traditional" },
        distributionTaxRates: {
          ...shippedTaxTables(),
          rothBracketOverlay: true,
          traditionalFallbackRate: 0.22,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
        },
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 60,
      people: onePerson(AS_OF.getFullYear() - 60),
      retirementYear: AS_OF.getFullYear() + 5,
      projectionEndYear: AS_OF.getFullYear() + 30,
      currentSalary: 150000,
      salaryGrowthRate: 0.03,
      salaryCap: null,
      salaryOverrides: [],
      budgetOverrides: [],
      irsLimitCaps: capsFromBaseLimits({
        baseLimits: {
          "401k": 23500,
          "403b": 23500,
          hsa: 4300,
          ira: 7000,
          brokerage: 0,
        },
        catchupLimits: {
          "401k": 7500,
          ira: 1000,
          hsa: 1000,
          "401k_super": 11250,
        },
        currentAge: 60,
      }),
      limitGrowthRate: 0.02,

      employerMatchRateByCategory: {
        "401k": 0.03,
        "403b": 0,
        hsa: 0,
        ira: 0,
        brokerage: 0,
      },
      startingBalances: {
        preTax: 900000,
        taxFree: 300000,
        afterTax: 200000,
        afterTaxBasis: 150000,
        hsa: 60000,
      },
      startingAccountBalances: {
        "401k": {
          structure: "roth_traditional",
          traditional: 700000,
          roth: 200000,
        },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 60000 },
        ira: {
          structure: "roth_traditional",
          traditional: 200000,
          roth: 100000,
        },
        brokerage: {
          structure: "basis_tracking",
          balance: 200000,
          basis: 150000,
        },
      },
      annualExpenses: 72000,
      decumulationAnnualExpenses: 72000,
      inflationRate: 0.025,
      returnRates: [{ label: "7%", rate: 0.07 }],
      socialSecurityAnnual: 24000,
      ssStartAge: 67,
      asOfDate: AS_OF,
      ...overrides,
    }),
  );
}

describe("firstDecumulationYearStatedNeed", () => {
  it("without a budget override, inflates decumulationAnnualExpenses to the first decumulation year's nominal dollars", () => {
    const result = calculateProjection(makeInput());
    const firstDecumYear = result.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    // $72,000 inflated at 2.5%/yr from 2025 to the first decumulation year
    // (2030, confirmed by an engine probe) -- 72000 * 1.025^5 = 81,461.39.
    expect(firstDecumYear.year).toBe(2030);
    expect(result.firstDecumulationYearStatedNeed).toBeCloseTo(81461.39, 2);
  });

  it("with a budget override active on the first decumulation year, reads the override instead of the stale inflated figure", () => {
    const base = calculateProjection(makeInput());
    const firstDecumYear = base.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    const result = calculateProjection(
      makeInput({
        // $4,000/mo today -> $48,000/yr, grown at 2.5% to its year: well
        // below the ~$81.5k inflated budget.
        budgetOverrides: [{ year: firstDecumYear.year, value: 4000 }],
      }),
    );
    const overriddenYear = result.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    const typed = 48000 * 1.025 ** (firstDecumYear.year - AS_OF.getFullYear());
    // The engine loop itself applied the override to projectedExpenses --
    // firstDecumulationYearStatedNeed must agree with it, not the
    // pre-override inflated figure.
    expect(overriddenYear.projectedExpenses).toBeCloseTo(typed, 2);
    expect(result.firstDecumulationYearStatedNeed).toBeCloseTo(typed, 2);
  });

  it("a budget override on a LATER year does not affect the first year's stated need", () => {
    const base = calculateProjection(makeInput());
    const firstDecumYear = base.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    const result = calculateProjection(
      makeInput({
        budgetOverrides: [{ year: firstDecumYear.year + 3, value: 4000 }],
      }),
    );
    expect(result.firstDecumulationYearStatedNeed).toBeCloseTo(81461.39, 2);
  });

  it("Rate-Seeded scenario's year-1 override carve-out: an override on the first decumulation year is ignored, matching spendingSourceOf", () => {
    const base = calculateProjection(makeInput());
    const firstDecumYear = base.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    const result = calculateProjection(
      makeInput({
        rateSeededDecumulationYear1: true,
        budgetOverrides: [{ year: firstDecumYear.year, value: 4000 }],
      }),
    );
    const overriddenYear = result.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    // spendingSourceOf (spending-source.ts) means the override was never
    // applied to year 1 of the loop either -- the actual spending is the
    // rate-seeded figure (withdrawalRate x balance), not the $48,000
    // override, and firstDecumulationYearStatedNeed must not pick up the
    // override here either. It stays the plain inflated stated-need figure
    // (matching the no-override case) -- a deliberately separate concept
    // from the rate-seeded actual, used by coast-fire.ts to ask "is the
    // rate-seeded plan spending at least as much as the household's stated
    // budget," so the two numbers are NOT expected to match each other.
    expect(overriddenYear.projectedExpenses).not.toBe(48000);
    expect(result.firstDecumulationYearStatedNeed).not.toBe(48000);
    expect(result.firstDecumulationYearStatedNeed).toBeCloseTo(81461.39, 2);
  });

  it("Rate-Seeded spending is the rate's until a later typed year, never a year-1 figure it skips", () => {
    const base = calculateProjection(makeInput());
    const firstYear = base.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!.year;
    expect(
      base.projectionByYear.find((y) => y.year === firstYear)!.spendingSource,
    ).toBe("budget");
    const result = calculateProjection(
      makeInput({
        rateSeededDecumulationYear1: true,
        budgetOverrides: [
          { year: firstYear, value: 4000 },
          { year: firstYear + 2, value: 4000 },
        ],
      }),
    );
    const row = (year: number) =>
      result.projectionByYear.find((y) => y.year === year)!;
    expect(row(firstYear).spendingSource).toBe("rate");
    expect(row(firstYear + 1).spendingSource).toBe("rate");
    expect(row(firstYear + 2).spendingSource).toBe("typed");
    expect(row(firstYear + 3).spendingSource).toBe("carried");
    expect(row(firstYear + 3).carriedFromYear).toBe(firstYear + 2);
    expect(row(firstYear + 2).carriedFromYear).toBeUndefined();
    // $48,000 a year today, grown at 2.5% to its year.
    expect(row(firstYear + 2).projectedExpenses).toBeCloseTo(
      48000 * 1.025 ** (firstYear + 2 - AS_OF.getFullYear()),
      2,
    );
  });

  it("a typed figure carries through its own phase only", () => {
    const firstYear = calculateProjection(makeInput()).projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!.year;
    const result = calculateProjection(
      makeInput({
        budgetOverrides: [
          { year: firstYear - 2, value: 4000 },
          { year: firstYear + 1, value: 4000 },
        ],
      }),
    );
    const source = (year: number) =>
      result.projectionByYear.find((y) => y.year === year)!.spendingSource;
    expect(source(firstYear - 2)).toBe("typed");
    expect(source(firstYear - 1)).toBe("carried");
    expect(source(firstYear)).toBe("budget");
    expect(source(firstYear + 1)).toBe("typed");
    expect(source(firstYear + 2)).toBe("carried");
  });
});

describe("firstDecumulationYearStatedNeed when retirement starts before a full year", () => {
  const firstRow = (input: ProjectionInput) => {
    const result = calculateProjection(input);
    const row = result.projectionByYear.find(
      (y) => y.phase === "decumulation",
    )!;
    return { result, row };
  };

  it("retiring this year after 4 work months (March–June): this year is the first decumulation year, not inflated, its retired months' share", () => {
    // 10 months left, 4 of them worked: 72,000 × 6/12 (UD-02).
    const { result, row } = firstRow(
      makeInput({
        retirementYear: AS_OF.getFullYear(),
        retirementYearWorkMonths: { 1: 4 },
      }),
    );
    expect(row.year).toBe(AS_OF.getFullYear());
    expect(result.firstDecumulationYearStatedNeed).toBe(36000);
  });

  it("retiring this year after 4 work months, with an override this year: the override's retired months' share", () => {
    // 4,000 a month, 48,000 a year × 6/12.
    const { result } = firstRow(
      makeInput({
        retirementYear: AS_OF.getFullYear(),
        retirementYearWorkMonths: { 1: 4 },
        budgetOverrides: [{ year: AS_OF.getFullYear(), value: 4000 }],
      }),
    );
    expect(result.firstDecumulationYearStatedNeed).toBe(24000);
  });

  it("already retired: this year is the first decumulation year, not inflated, its months' share", () => {
    // As of March 7, 10 of 12 months are left: 72,000 × 10/12 (UD-01).
    const { result, row } = firstRow(
      makeInput({ retirementYear: AS_OF.getFullYear() - 3 }),
    );
    expect(row.year).toBe(AS_OF.getFullYear());
    expect(result.firstDecumulationYearStatedNeed).toBe(60000);
  });

  it("already retired, with an override this year: the override's months' share", () => {
    // 4,000 a month, 48,000 a year × 10/12 (UD-01).
    const { result } = firstRow(
      makeInput({
        retirementYear: AS_OF.getFullYear() - 3,
        budgetOverrides: [{ year: AS_OF.getFullYear(), value: 4000 }],
      }),
    );
    expect(result.firstDecumulationYearStatedNeed).toBe(40000);
  });

  // The stated need is the budget the loop seeded, so with an override in
  // the retirement year and an expense ending the next it equals that
  // year's budget-only expenses.
  it("with an override in the retirement year and an ending the next, it equals the first year's budget-only expenses", () => {
    const { result, row } = firstRow(
      makeInput({
        retirementYear: AS_OF.getFullYear(),
        budgetOverrides: [{ year: AS_OF.getFullYear(), value: 5000 }],
        expenseEndings: [
          {
            year: AS_OF.getFullYear() + 1,
            accumulation: 0,
            decumulation: 0.3,
          },
        ],
      }),
    );
    expect(result.firstDecumulationYearStatedNeed).toBe(row.budgetOnlyExpenses);
  });
});
