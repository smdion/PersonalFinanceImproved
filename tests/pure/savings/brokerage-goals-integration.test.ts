/**
 * Brokerage goals consumer integration tests.
 *
 * Exercises the full pipeline: engine output -> calculateBrokerageGoals() ->
 * the figures that matter, pinned by name (they were a 123 KB snapshot).
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import { calculateBrokerageGoals } from "@/lib/pure/savings/brokerage-goals";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import type { BrokerageGoalInput } from "@/lib/pure/savings/brokerage-goals";
import { capsFromBaseLimits, withCapsAge } from "../../helpers/irs-limit-caps";
import { shippedTaxTables } from "../../helpers/tax-data";
import { makeAccumulationDefaults } from "../fixtures/engine-fixtures";
import { onePerson } from "../../fixtures/engine-people";
import { engineInput, type FixtureInput } from "../fixtures/engine-input";

const AS_OF = new Date("2025-03-07");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a minimal valid engine input with sensible defaults. */
function makeInput(overrides: Partial<FixtureInput> = {}): ProjectionInput {
  return engineInput(
    withCapsAge({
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
          rothBracketOverlay: true,
          ...shippedTaxTables(),
          traditionalFallbackRate: 0.22,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
        },
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 35,
      people: onePerson(AS_OF.getFullYear() - 35),
      retirementYear: AS_OF.getFullYear() + 30,
      projectionEndYear: AS_OF.getFullYear() + 55,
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
        currentAge: 35,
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
        preTax: 110000,
        taxFree: 40000,
        afterTax: 30000,
        afterTaxBasis: 20000,
        hsa: 15000,
      },
      startingAccountBalances: {
        "401k": {
          structure: "roth_traditional",
          traditional: 80000,
          roth: 20000,
        },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 15000 },
        ira: { structure: "roth_traditional", traditional: 30000, roth: 20000 },
        brokerage: {
          structure: "basis_tracking",
          balance: 30000,
          basis: 20000,
        },
      },
      annualExpenses: 72000,
      decumulationAnnualExpenses: 72000,
      inflationRate: 0.025,
      returnRates: [{ label: "7%", rate: 0.07 }],
      socialSecurityAnnual: 36000,
      ssStartAge: 67,
      asOfDate: AS_OF,
      ...overrides,
    }),
  );
}

// Round all numbers in an object to avoid floating-point noise
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function roundDeep(obj: unknown, decimals = 2): any {
  if (typeof obj === "number")
    return Math.round(obj * 10 ** decimals) / 10 ** decimals;
  if (Array.isArray(obj)) return obj.map((v) => roundDeep(v, decimals));
  if (obj !== null && typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      result[k] = roundDeep(v, decimals);
    }
    return result;
  }
  return obj;
}

/** What a fixture pins (the figures its old whole-result snapshot held
 *  that matter): every goal, the warnings, the year count, each goal
 *  year's flows, withdrawals and accounts, and the first and last years. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function headline(result: unknown): any {
  const r = roundDeep(result);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ys: any[] = r.projectionByYear;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const year = (y: any) => ({
    year: y.year,
    contribution: y.contribution,
    overflow: y.overflow,
    growth: y.growth,
    endBalance: y.endBalance,
    endBasis: y.endBasis,
  });
  return {
    goals: r.goals,
    warnings: r.warnings,
    years: ys.length,
    goalYears: ys
      .filter((y) => y.goalWithdrawals.length > 0)
      .map((y) => ({
        ...year(y),
        goalWithdrawals: y.goalWithdrawals,
        individualAccounts: y.individualAccounts,
      })),
    first: year(ys[0]),
    last: year(ys.at(-1)),
  };
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

describe("brokerage goals integration", () => {
  it("fixture 1: basic brokerage goals — two goals at different target years", () => {
    const goals: BrokerageGoalInput[] = [
      {
        id: 1,
        name: "Down payment",
        targetAmount: 50000,
        targetYear: 2030,
        priority: 1,
      },
      {
        id: 2,
        name: "Car fund",
        targetAmount: 25000,
        targetYear: 2028,
        priority: 2,
      },
    ];

    const input = makeInput({
      syntheticParents: { brokerage: "Portfolio" },
      brokerageGoals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: g.targetAmount,
        targetYear: g.targetYear,
        priority: g.priority,
      })),
    });
    const engineResult = calculateProjection(input);

    const bgResult = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals,
      engineYears: engineResult.projectionByYear,
    });

    expect(bgResult.projectionByYear.length).toBeGreaterThan(0);
    expect(bgResult.goals).toHaveLength(2);
    // Explicit value assertions — this fixture previously relied on
    // toMatchSnapshot() alone for its financial content, matching the T13
    // convention engine-snapshot.test.ts uses. Goals draw only the Portfolio
    // brokerage; overflow saving lands in the Retirement brokerage.
    const downPayment = bgResult.goals.find((g) => g.id === 1)!;
    // A goal's target is after tax: the car fund draws 25,000 plus its gain's
    // tax (26,964.22 − 1,964.22 = 25,000), so the down payment gets
    // 13,645.73 − 1,127.28 = 12,518.45 of its 50,000.
    expect(downPayment.funded).toBe(false);
    expect(downPayment.actualWithdrawal).toBe(13645.73);
    expect(downPayment.shortfall).toBe(37481.55);
    expect(headline(bgResult)).toEqual({
      goals: [
        {
          actualWithdrawal: 13645.73,
          funded: false,
          id: 1,
          name: "Down payment",
          projectedBalance: 13645.73,
          shortfall: 37481.55,
          targetAmount: 50000,
          targetYear: 2030,
          taxCost: 1127.28,
        },
        {
          actualWithdrawal: 26964.22,
          funded: true,
          id: 2,
          name: "Car fund",
          projectedBalance: 38882.93,
          shortfall: 0,
          targetAmount: 25000,
          targetYear: 2028,
          taxCost: 1964.22,
        },
      ],
      warnings: [],
      years: 56,
      goalYears: [
        {
          year: 2028,
          contribution: 0,
          overflow: 0,
          growth: 2543.74,
          endBalance: 11918.71,
          endBasis: 6130.56,
          goalWithdrawals: [
            {
              amount: 26964.22,
              basisPortion: 13869.44,
              gainsPortion: 13094.78,
              goalId: 2,
              name: "Car fund",
              taxCost: 1964.22,
            },
          ],
          individualAccounts: [],
        },
        {
          year: 2030,
          contribution: 0,
          overflow: 0,
          growth: 892.71,
          endBalance: 0,
          endBasis: 0,
          goalWithdrawals: [
            {
              amount: 13645.73,
              basisPortion: 6130.56,
              gainsPortion: 7515.17,
              goalId: 1,
              name: "Down payment",
              taxCost: 1127.28,
            },
          ],
          individualAccounts: [],
        },
      ],
      first: {
        year: 2025,
        contribution: 0,
        overflow: 0,
        growth: 1740.06,
        endBalance: 31740.06,
        endBasis: 20000,
      },
      last: {
        year: 2080,
        contribution: 0,
        overflow: 0,
        growth: 0,
        endBalance: 0,
        endBasis: 0,
      },
    });
  });

  it("fixture 2: goals with overflow — high contributions forcing brokerage overflow", () => {
    const goals: BrokerageGoalInput[] = [
      {
        id: 1,
        name: "Down payment",
        targetAmount: 50000,
        targetYear: 2030,
        priority: 1,
      },
    ];

    const input = makeInput({
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.5,
        accountSplits: {
          "401k": 0.4,
          "403b": 0,
          hsa: 0.1,
          ira: 0.15,
          brokerage: 0.35,
        },
      }),
      currentSalary: 300000,
      syntheticParents: { brokerage: "Portfolio" },
      brokerageGoals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: g.targetAmount,
        targetYear: g.targetYear,
        priority: g.priority,
      })),
    });
    const engineResult = calculateProjection(input);

    const bgResult = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals,
      engineYears: engineResult.projectionByYear,
    });

    // With 50% contribution rate at $300k, the engine overflows; that
    // overflow is Retirement saving, so the Brokerage view (Portfolio money,
    // what goals draw) shows none of it.
    expect(
      engineResult.projectionByYear.some(
        (y) => y.phase === "accumulation" && y.overflowToBrokerage > 0,
      ),
    ).toBe(true);
    expect(bgResult.projectionByYear.every((y) => y.overflow === 0)).toBe(true);
    expect(headline(bgResult)).toEqual({
      goals: [
        {
          actualWithdrawal: 44517.07,
          funded: false,
          id: 1,
          name: "Down payment",
          projectedBalance: 44517.07,
          shortfall: 9160.49,
          targetAmount: 50000,
          targetYear: 2030,
          taxCost: 3677.56,
        },
      ],
      warnings: [],
      years: 56,
      goalYears: [
        {
          year: 2030,
          contribution: 0,
          overflow: 0,
          growth: 2912.33,
          endBalance: 0,
          endBasis: 0,
          goalWithdrawals: [
            {
              amount: 44517.07,
              basisPortion: 20000,
              gainsPortion: 24517.07,
              goalId: 1,
              name: "Down payment",
              taxCost: 3677.56,
            },
          ],
          individualAccounts: [],
        },
      ],
      first: {
        year: 2025,
        contribution: 0,
        overflow: 0,
        growth: 1740.06,
        endBalance: 31740.06,
        endBasis: 20000,
      },
      last: {
        year: 2080,
        contribution: 0,
        overflow: 0,
        growth: 0,
        endBalance: 0,
        endBasis: 0,
      },
    });
  });

  it("fixture 3: goals with brokerage ramp — increasing contributions over time", () => {
    const goals: BrokerageGoalInput[] = [
      {
        id: 1,
        name: "Vacation home",
        targetAmount: 100000,
        targetYear: 2035,
        priority: 1,
      },
    ];

    const input = makeInput({
      brokerageContributionRamp: 2000,
      syntheticParents: { brokerage: "Portfolio" },
      brokerageGoals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: g.targetAmount,
        targetYear: g.targetYear,
        priority: g.priority,
      })),
    });
    const engineResult = calculateProjection(input);

    const bgResult = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals,
      engineYears: engineResult.projectionByYear,
    });

    expect(bgResult.goals).toHaveLength(1);
    // Explicit value assertions.
    // After tax: 105,994.52 − 5,994.52 = 100,000.
    expect(bgResult.goals[0]!.funded).toBe(true);
    expect(bgResult.goals[0]!.actualWithdrawal).toBe(105994.52);
    expect(bgResult.goals[0]!.shortfall).toBe(0);
    expect(headline(bgResult)).toEqual({
      goals: [
        {
          actualWithdrawal: 105994.52,
          funded: true,
          id: 1,
          name: "Vacation home",
          projectedBalance: 208678.95,
          shortfall: 0,
          targetAmount: 100000,
          targetYear: 2035,
          taxCost: 5994.52,
        },
      ],
      warnings: [],
      years: 56,
      goalYears: [
        {
          year: 2035,
          // The annual increase: $2,000 × 10 years.
          contribution: 20000,
          overflow: 0,
          growth: 13651.89,
          endBalance: 102684.43,
          endBasis: 63968.96,
          goalWithdrawals: [
            {
              amount: 105994.52,
              basisPortion: 66031.04,
              gainsPortion: 39963.48,
              goalId: 1,
              name: "Vacation home",
              taxCost: 5994.52,
            },
          ],
          individualAccounts: [],
        },
      ],
      first: {
        year: 2025,
        contribution: 0,
        overflow: 0,
        growth: 1740.06,
        endBalance: 31740.06,
        endBasis: 20000,
      },
      last: {
        year: 2080,
        contribution: 80000,
        overflow: 0,
        growth: 688846.04,
        endBalance: 10529503.82,
        endBasis: 823968.96,
      },
    });
  });

  it("fixture 4: goals with parentCategoryFilter — individual accounts filtered", () => {
    const goals: BrokerageGoalInput[] = [
      {
        id: 1,
        name: "Down payment",
        targetAmount: 40000,
        targetYear: 2030,
        priority: 1,
      },
    ];

    const input = makeInput({
      // Every account makeInput()'s balances hold, so the two agree; the
      // brokerages sum to its brokerage balance (30000) -- a mismatch there
      // is a real correction the engine applies at end of year, and this
      // fixture isn't testing that.
      individualAccounts: [
        {
          name: "401k",
          category: "401k",
          taxType: "preTax",
          startingBalance: 80000,
          parentCategory: "Retirement",
        },
        {
          name: "401k",
          category: "401k",
          taxType: "taxFree",
          startingBalance: 20000,
          parentCategory: "Retirement",
        },
        {
          name: "IRA",
          category: "ira",
          taxType: "preTax",
          startingBalance: 30000,
          parentCategory: "Retirement",
        },
        {
          name: "IRA",
          category: "ira",
          taxType: "taxFree",
          startingBalance: 20000,
          parentCategory: "Retirement",
        },
        {
          name: "HSA",
          category: "hsa",
          taxType: "hsa",
          startingBalance: 15000,
          parentCategory: "Retirement",
        },
        {
          name: "Taxable Brokerage",
          category: "brokerage",
          taxType: "afterTax",
          startingBalance: 18000,
          parentCategory: "Portfolio",
        },
        {
          name: "ESPP",
          category: "brokerage",
          taxType: "afterTax",
          startingBalance: 9000,
          parentCategory: "Portfolio",
        },
        {
          // A retirement brokerage: goals (Portfolio money) never draw it.
          name: "Retirement Brokerage",
          category: "brokerage",
          taxType: "afterTax",
          startingBalance: 3000,
          parentCategory: "Retirement",
        },
      ],
      brokerageGoals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: g.targetAmount,
        targetYear: g.targetYear,
        priority: g.priority,
      })),
    });
    const engineResult = calculateProjection(input);

    const bgResult = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals,
      engineYears: engineResult.projectionByYear,
    });

    expect(bgResult.goals).toHaveLength(1);
    // Explicit value assertions.
    // Portfolio accounts only ($27,000 grown to 2030); the goal draws all of
    // it and none from the retirement brokerage. Its 40,000 is after tax:
    // 40,065.37 − 3,309.81 = 36,755.56 reaches it, 3,244.44 short.
    expect(bgResult.goals[0]!.funded).toBe(false);
    expect(bgResult.goals[0]!.actualWithdrawal).toBe(40065.37);
    expect(bgResult.goals[0]!.projectedBalance).toBe(40065.37);
    expect(headline(bgResult)).toEqual({
      goals: [
        {
          actualWithdrawal: 40065.37,
          funded: false,
          id: 1,
          name: "Down payment",
          projectedBalance: 40065.37,
          shortfall: 3244.44,
          targetAmount: 40000,
          targetYear: 2030,
          taxCost: 3309.81,
        },
      ],
      warnings: [],
      years: 56,
      goalYears: [
        {
          year: 2030,
          contribution: 0,
          overflow: 0,
          growth: 2621.1,
          endBalance: 0,
          endBasis: 0,
          goalWithdrawals: [
            {
              amount: 40065.37,
              basisPortion: 18000,
              gainsPortion: 22065.37,
              goalId: 1,
              name: "Down payment",
              taxCost: 3309.81,
            },
          ],
          individualAccounts: [
            {
              balance: 0,
              category: "brokerage",
              contribution: 0,
              employerMatch: 0,
              growth: 1747.4,
              intentionalContribution: 0,
              name: "Taxable Brokerage",
              overflowContribution: 0,
            },
            {
              balance: 0,
              category: "brokerage",
              contribution: 0,
              employerMatch: 0,
              growth: 873.7,
              intentionalContribution: 0,
              name: "ESPP",
              overflowContribution: 0,
            },
          ],
        },
      ],
      first: {
        year: 2025,
        contribution: 0,
        overflow: 0,
        growth: 1566.06,
        endBalance: 28566.06,
        endBasis: 18000,
      },
      last: {
        year: 2080,
        contribution: 0,
        overflow: 0,
        growth: 0,
        endBalance: 0,
        endBasis: 0,
      },
    });
  });

  // J39 (BL-V): basis is what was paid (IRC § 1012), so a brokerage below
  // cost shows its basis above the balance and a negative unrealized gain.
  // At a 0% return every dollar put in is basis, so the $10,000 loss stays.
  it("a brokerage below cost shows its real basis and a negative gain (held accounts)", () => {
    const input = makeInput({
      returnRates: [{ label: "0%", rate: 0 }],
      individualAccounts: [
        {
          name: "401k",
          category: "401k",
          taxType: "preTax",
          startingBalance: 80000,
          parentCategory: "Retirement",
        },
        {
          name: "Taxable Brokerage",
          category: "brokerage",
          taxType: "afterTax",
          startingBalance: 30000,
          startingBasis: 40000,
          parentCategory: "Portfolio",
        },
      ],
    });
    const engineResult = calculateProjection(input);
    const first = engineResult.projectionByYear[0]!;
    const row = first.individualAccountBalances.find(
      (ia) => ia.name === "Taxable Brokerage",
    )!;
    expect(row.costBasis! - row.balance).toBeCloseTo(10000, 2);

    const year = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals: [],
      engineYears: engineResult.projectionByYear,
    }).projectionByYear[0]!;
    expect(year.endBasis).toBeCloseTo(year.endBalance + 10000, 2);
    expect(year.unrealizedGain).toBeCloseTo(-10000, 2);
  });

  it("a goal the Portfolio brokerage can fund only in part draws what it holds and warns; a funded one doesn't", () => {
    const year = AS_OF.getFullYear() + 1;
    const run = (targetAmount: number) => {
      const row = calculateProjection(
        makeInput({
          returnRates: [{ label: "0%", rate: 0 }],
          individualAccounts: [
            {
              name: "Taxable Brokerage",
              category: "brokerage",
              taxType: "afterTax",
              startingBalance: 30000,
              startingBasis: 30000,
              parentCategory: "Portfolio",
            },
          ],
          brokerageGoals: [
            {
              id: 1,
              name: "Boat",
              targetAmount,
              targetYear: year,
              priority: 1,
            },
          ],
        }),
      ).projectionByYear.find((y) => y.year === year)!;
      if (row.phase !== "accumulation") throw new Error("a working year");
      return row;
    };
    const short = run(10_000_000);
    const drawn = short.brokerageGoalWithdrawals[0]!.amount;
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThan(10_000_000);
    expect(short.warnings).toContain(
      'Brokerage goal "Boat" part-funded — insufficient balance',
    );
    const funded = run(10_000);
    expect(funded.brokerageGoalWithdrawals[0]!.amount).toBe(10_000);
    for (const state of ["part-funded", "unfunded"])
      expect(funded.warnings).not.toContain(
        `Brokerage goal "Boat" ${state} — insufficient balance`,
      );
  });

  it("a plan with no accounts entered counts only its Portfolio money, and says when it has none", () => {
    // The synthetic brokerage is Retirement's (no syntheticParents): its
    // money and its overflow saving are retirement money, which no goal draws.
    const engineYears = calculateProjection(makeInput()).projectionByYear;
    const result = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals: [],
      engineYears,
    });
    expect(engineYears[0]!.balanceByTaxType.afterTax).toBeGreaterThan(0);
    for (const year of result.projectionByYear) {
      expect(year.endBalance, String(year.year)).toBe(0);
      expect(year.contribution, String(year.year)).toBe(0);
      expect(year.overflow, String(year.year)).toBe(0);
      expect(year.growth, String(year.year)).toBe(0);
    }
    expect(result.warnings).toContain(
      "No Portfolio-category accounts found — brokerage goals will show as shortfalls",
    );
  });

  it("the annual increase is Portfolio saving: named in the year's contributions, and no warning once a year holds it", () => {
    // No accounts entered: the ramp lands in the projected Portfolio
    // brokerage, which holds nothing in year 0 (no ramp yet).
    const engineYears = calculateProjection(
      makeInput({ brokerageContributionRamp: 1000 }),
    ).projectionByYear;
    const result = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals: [],
      engineYears,
    });
    const [first, second, third] = result.projectionByYear;
    expect(first!.ramp).toBe(0);
    expect(second!.ramp).toBe(1000);
    expect(third!.ramp).toBe(2000);
    expect(third!.contribution).toBe(2000);
    expect(result.warnings).not.toContain(
      "No Portfolio-category accounts found — brokerage goals will show as shortfalls",
    );
  });

  it("a brokerage below cost shows its real basis and a negative gain (no held accounts)", () => {
    const input = makeInput({
      syntheticParents: { brokerage: "Portfolio" },
      returnRates: [{ label: "0%", rate: 0 }],
      startingBalances: {
        preTax: 110000,
        taxFree: 40000,
        afterTax: 30000,
        afterTaxBasis: 40000,
        hsa: 15000,
      },
      startingAccountBalances: {
        "401k": {
          structure: "roth_traditional",
          traditional: 80000,
          roth: 20000,
        },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 15000 },
        ira: { structure: "roth_traditional", traditional: 30000, roth: 20000 },
        brokerage: {
          structure: "basis_tracking",
          balance: 30000,
          basis: 40000,
        },
      },
    });
    const year = calculateBrokerageGoals({
      asOfDate: AS_OF,
      goals: [],
      engineYears: calculateProjection(input).projectionByYear,
    }).projectionByYear[0]!;
    expect(year.endBasis).toBeCloseTo(year.endBalance + 10000, 2);
    expect(year.unrealizedGain).toBeCloseTo(-10000, 2);
  });
});
