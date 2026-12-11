/** The year-by-year inflation path every compounding site reads. */
import { describe, expect, it } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import {
  buildInflationPath,
  retirementSpendingGrowth,
  runInflationPath,
} from "@/lib/pure/engine/inflation-path";
import { acct, household } from "../fixtures/two-person-household";
import { taxGrowthFactor } from "@/lib/pure/engine/bracket-growth";
import { applySpendingDecline } from "@/lib/pure/engine/spending-strategies/spending-decline";

const plan = {
  inflationRate: 0.03,
  postRetirementRaise: 0.02,
  baseYear: 2026,
};

describe("retirementSpendingGrowth", () => {
  it("is the raise when set, and the inflation rate when blank", () => {
    expect(retirementSpendingGrowth(plan)).toBe(0.02);
    expect(retirementSpendingGrowth({ inflationRate: 0.03 })).toBe(0.03);
    expect(
      buildInflationPath({ ...plan, postRetirementRaise: undefined }).postRate(
        5,
      ),
    ).toBe(0.03);
  });

  it("holds a stored rate to the engine's bounds, as runInflationPath does", () => {
    expect(retirementSpendingGrowth({ inflationRate: 0.3 })).toBe(0.2);
    expect(
      retirementSpendingGrowth({
        inflationRate: 0.03,
        postRetirementRaise: -0.5,
      }),
    ).toBe(-0.1);
    const asOfDate = new Date(2026, 0, 1);
    const held = runInflationPath(
      { asOfDate, inflationShocks: [0, 0.01] },
      { inflationRate: 0.3, postRetirementRaise: 0.25 },
    );
    expect(held.rate(1)).toBeCloseTo(0.21, 12);
    expect(held.postRate(5)).toBe(0.2);
    expect(held.growth(3)).toBeCloseTo(1.21 * 1.2 ** 2, 12);
  });
});

describe("no shocks", () => {
  const p = buildInflationPath(plan);
  it("is exactly the closed forms", () => {
    expect(p.growth(17)).toBe(Math.pow(1.03, 17));
    expect(p.growthSinceVintage(2040, 2026)).toBe(
      taxGrowthFactor(2040, 2026, 0.03),
    );
    expect(p.growthSinceVintage(2040, 2026, 2)).toBe(
      taxGrowthFactor(2042, 2026, 0.03),
    );
    expect(p.shockedGrowthBetween(1, 5)).toBeNull();
  });
});

describe("with shocks", () => {
  const shocks = [0.5, 0.01, -0.01, 0, 0.02];
  const p = buildInflationPath({ ...plan, shocks });

  it("never compounds index 0, and each index compounds its own rate", () => {
    expect(p.growth(0)).toBe(1);
    expect(p.growth(1)).toBeCloseTo(1.04, 12);
    expect(p.growth(2)).toBeCloseTo(1.04 * 1.02, 12);
  });

  it("one shock moves both rates, keeping the gap", () => {
    expect(p.rate(1) - p.postRate(1)).toBeCloseTo(0.01, 12);
    expect(p.rate(2) - p.postRate(2)).toBeCloseTo(0.01, 12);
  });

  it("stays finite past the shocks, at the plan's rate", () => {
    expect(p.growth(6)).toBeCloseTo(p.growth(4) * 1.03 ** 2, 10);
    expect(p.rate(9)).toBe(0.03);
    expect(Number.isFinite(p.growthSinceVintage(2031, 2026, 2))).toBe(true);
  });

  it("grows a table from its own vintage", () => {
    // Older than the plan's start: the plan's rate up to it, then the path.
    expect(p.growthSinceVintage(2028, 2024)).toBeCloseTo(
      1.03 ** 2 * p.growth(2),
      10,
    );
    expect(p.growthSinceVintage(2028, 2026)).toBeCloseTo(p.growth(2), 10);
    // Newer: only the years since it.
    expect(p.growthSinceVintage(2029, 2027)).toBeCloseTo(
      p.growth(3) / p.growth(1),
      10,
    );
    expect(p.growthSinceVintage(2027, 2028)).toBe(1);
    expect(p.growthSinceVintage(2028, undefined)).toBe(1);
  });

  it("a look ahead uses the plan's rate, not a future year's draw", () => {
    expect(p.growthSinceVintage(2027, 2026, 2)).toBeCloseTo(
      p.growth(1) * 1.03 ** 2,
      10,
    );
  });

  it("keeps a wild draw from reaching zero, without a tighter clamp", () => {
    const wild = buildInflationPath({ ...plan, shocks: [0, -5, 0.3] });
    expect(wild.rate(1)).toBe(-0.5);
    expect(wild.rate(2)).toBeCloseTo(0.33, 12);
  });
});

describe("a run's rows carry its price level", () => {
  // Working to 2028, retired after; a shock each year. Each row's price
  // level is the run's own path at its year, 1 in the as-of year.
  const rates = { inflationRate: 0.03, postRetirementRaise: 0.02 };
  const input = household([acct("IRA", "ira", 500_000, 1)], {
    ...rates,
    retirementYear: 2029,
    projectionEndYear: 2033,
    inflationShocks: [0.01, -0.02, 0.03, 0, 0.01, 0.02, 0],
  });

  it("is runInflationPath's growth at each row, in both phases", () => {
    const rows = calculateProjection(input).projectionByYear;
    const path = runInflationPath(input, rates);
    expect(rows[0]!.priceLevel).toBe(1);
    expect(new Set(rows.map((r) => r.phase))).toEqual(
      new Set(["accumulation", "decumulation"]),
    );
    for (const row of rows)
      expect(row.priceLevel).toBe(path.growth(row.year - 2026));
  });
});

describe("Spending Decline in a trial", () => {
  // Bug pin (strategies verdict N2): this asserts the closed form from the
  // first amount, which ignores typed budgets and expense endings. The
  // answer key's strategies/N2 (61,133.30, answer-key-strategies.test.ts)
  // replaces it in v0.11 Strategies "RMD Spending starts at a hard-coded
  // 72" (Spending Decline: carry last year's amount). Values unchanged.
  it("uses the CPI each year saw, not this year's rate for every year", () => {
    const result = applySpendingDecline({ annualDeclineRate: 0.02 }, {
      projectedExpenses: 1,
      portfolioBalance: 1,
      effectiveInflation: 0.1,
      cpiInflation: 0.1, // this year's spike
      cpiGrowthSinceStart: 1.1 * 1.02 * 1.02,
      hasBudgetOverride: false,
      expenseEndingFactor: 1,
      rmdOwners: () => [],
      yearIndex: 13,
      age: 68,
      crossYearState: {
        decumulationYearCount: 3,
        initialWithdrawalAmount: 50_000,
      },
    } as never);
    expect(result.projectedExpenses).toBeCloseTo(
      50_000 * 1.1 * 1.02 * 1.02 * 0.98 ** 3,
      2,
    );
  });
});
