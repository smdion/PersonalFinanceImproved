/**
 * Unit tests for spending strategy engine modules.
 *
 * Each strategy is tested in isolation with the common SpendingStrategyInput interface.
 */
import { describe, it, expect } from "vitest";
import { applyForgoInflation } from "@/lib/pure/engine/spending-strategies/forgo-inflation";
import { applySpendingDecline } from "@/lib/pure/engine/spending-strategies/spending-decline";
import { applyConstantPercentage } from "@/lib/pure/engine/spending-strategies/constant-percentage";
import { applyEndowment } from "@/lib/pure/engine/spending-strategies/endowment";
import { applyVanguardDynamic } from "@/lib/pure/engine/spending-strategies/vanguard-dynamic";
import { applyRmdSpending } from "@/lib/pure/engine/spending-strategies/rmd-spending";
import {
  applySpendingStrategy,
  initialCrossYearState,
} from "@/lib/pure/engine/spending-strategy";
import type {
  SpendingStrategyInput,
  SpendingCrossYearState,
} from "@/lib/pure/engine/types/spending-strategy";

function makeInput(
  overrides: Partial<SpendingStrategyInput> = {},
): SpendingStrategyInput {
  return {
    projectedExpenses: 50000,
    portfolioBalance: 1000000,
    effectiveInflation: 0.03,
    cpiInflation: 0.025,
    hasBudgetOverride: false,
    expenseEndingFactor: 1,
    rmdOwners: () => [],
    yearIndex: 1,
    yearsToProjectionEnd: 30,
    age: 66,
    ssIncome: 0,
    crossYearState: initialCrossYearState(),
    ...overrides,
  };
}

function stateWith(
  overrides: Partial<SpendingCrossYearState>,
): SpendingCrossYearState {
  return { ...initialCrossYearState(), ...overrides };
}

// ---------------------------------------------------------------------------
// Forgo Inflation After Loss
// ---------------------------------------------------------------------------

describe("forgo_inflation_after_loss", () => {
  it("captures initial amount on first year", () => {
    const result = applyForgoInflation({}, makeInput());
    expect(result.projectedExpenses).toBe(50000);
    expect(result.updatedState.initialWithdrawalAmount).toBe(50000);
    expect(result.action).toBeNull();
  });

  it("skips inflation after a loss year", () => {
    const input = makeInput({
      projectedExpenses: 51500, // already inflated by orchestrator
      effectiveInflation: 0.03,
      crossYearState: stateWith({
        initialWithdrawalAmount: 50000,
        priorYearReturn: -0.1,
      }),
    });
    const result = applyForgoInflation({}, input);
    expect(result.projectedExpenses).toBeCloseTo(51500 / 1.03, 2);
    expect(result.action).toBe("skip_inflation");
  });

  it("does NOT skip inflation after a gain year", () => {
    const input = makeInput({
      projectedExpenses: 51500,
      crossYearState: stateWith({
        initialWithdrawalAmount: 50000,
        priorYearReturn: 0.08,
      }),
    });
    const result = applyForgoInflation({}, input);
    expect(result.projectedExpenses).toBe(51500);
    expect(result.action).toBeNull();
  });

  it("does not skip inflation if budget override active", () => {
    const input = makeInput({
      projectedExpenses: 51500,
      hasBudgetOverride: true,
      crossYearState: stateWith({
        initialWithdrawalAmount: 50000,
        priorYearReturn: -0.1,
      }),
    });
    const result = applyForgoInflation({}, input);
    expect(result.projectedExpenses).toBe(51500);
    expect(result.action).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Spending Decline
// ---------------------------------------------------------------------------

describe("spending_decline", () => {
  it("captures initial amount on first year", () => {
    const result = applySpendingDecline(
      { annualDeclineRate: 0.02 },
      makeInput(),
    );
    expect(result.projectedExpenses).toBe(50000);
    expect(result.updatedState.initialWithdrawalAmount).toBe(50000);
    // decumulationYearCount is now orchestrator-managed, not strategy-managed
    expect(result.updatedState.decumulationYearCount).toBeUndefined();
  });

  // With nothing typed or ended, carrying last year's amount is the closed
  // form from year 1 (strategies/N2 and SD-TYPED cover the other cases).
  it("5-year real decline matches formula (CPI-adjusted)", () => {
    const initial = 50000;
    const rate = 0.02;
    const cpi = 0.025; // from makeInput default
    const yearCount = 5;
    const input = makeInput({
      crossYearState: stateWith({
        initialWithdrawalAmount: initial,
        decumulationYearCount: yearCount,
      }),
    });
    const result = applySpendingDecline({ annualDeclineRate: rate }, input);
    // Real decline: spending grows with CPI but declines by the decline rate
    const realDeclineFactor = (1 + cpi) * (1 - rate);
    const expected = initial * Math.pow(realDeclineFactor, yearCount);
    expect(result.projectedExpenses).toBeCloseTo(expected, 2);
    expect(result.action).toBe("decline");
  });

  it("does not manage year count (orchestrator-managed)", () => {
    const input = makeInput({
      crossYearState: stateWith({
        initialWithdrawalAmount: 50000,
        decumulationYearCount: 3,
      }),
    });
    const result = applySpendingDecline({ annualDeclineRate: 0.02 }, input);
    // decumulationYearCount is orchestrator-managed; strategy reads but doesn't write
    expect(result.updatedState.decumulationYearCount).toBeUndefined();
    // Verify it still reads the count correctly for the real decline formula
    const cpi = 0.025;
    const realDeclineFactor = (1 + cpi) * (1 - 0.02);
    const expected = 50000 * Math.pow(realDeclineFactor, 3);
    expect(result.projectedExpenses).toBeCloseTo(expected, 2);
  });

  it("a typed year spends as typed and the decline restarts from it", () => {
    const typed = applySpendingDecline(
      { annualDeclineRate: 0.02 },
      makeInput({
        projectedExpenses: 60_000,
        hasBudgetOverride: true,
        crossYearState: stateWith({
          initialWithdrawalAmount: 50_000,
          decumulationYearCount: 3,
        }),
      }),
    );
    expect(typed.projectedExpenses).toBe(60_000);
    // Next year: 60,000 × 1.025 × 0.98 = 60,270.
    const next = applySpendingDecline(
      { annualDeclineRate: 0.02 },
      makeInput({
        projectedExpenses: 60_000,
        crossYearState: stateWith({
          ...typed.updatedState,
          decumulationYearCount: 4,
        }),
      }),
    );
    expect(next.projectedExpenses).toBe(60_270);
  });

  it("an ending scales the carried amount; a trial compounds its own CPI", () => {
    // Last year 50,000 × 1.1 × 0.98 = 53,900 (a trial: CPI 10% since year 1);
    // a quarter ended, so 40,425 carried. This year CPI 20%: 40,425 × 1.2 ×
    // 0.98 = 47,539.80 (growth since year 1: 1.1 × 1.2 = 1.32).
    const result = applySpendingDecline(
      { annualDeclineRate: 0.02 },
      makeInput({
        projectedExpenses: 40_425,
        expenseEndingFactor: 0.75,
        cpiGrowthSinceStart: 1.32,
        crossYearState: stateWith({
          initialWithdrawalAmount: 50_000,
          decumulationYearCount: 2,
        }),
      }),
    );
    expect(result.projectedExpenses).toBe(47_539.8);
  });
});

// ---------------------------------------------------------------------------
// Constant Percentage
// ---------------------------------------------------------------------------

describe("constant_percentage", () => {
  it("first year sets initial amount", () => {
    const result = applyConstantPercentage(
      { withdrawalPercent: 0.05, floorPercent: 0.9 },
      makeInput(),
    );
    expect(result.projectedExpenses).toBe(50000); // 1M * 5%
    expect(result.updatedState.initialWithdrawalAmount).toBe(50000);
  });

  it("withdraws percentage of current balance", () => {
    const input = makeInput({
      portfolioBalance: 1200000,
      crossYearState: stateWith({ initialWithdrawalAmount: 50000 }),
    });
    const result = applyConstantPercentage(
      { withdrawalPercent: 0.05, floorPercent: 0.9 },
      input,
    );
    expect(result.projectedExpenses).toBe(60000); // 1.2M * 5%
    expect(result.action).toBeNull();
  });

  it("floor activates when balance drops significantly", () => {
    const input = makeInput({
      portfolioBalance: 400000, // 400k * 5% = 20k, but floor = 50k * 90% = 45k
      crossYearState: stateWith({ initialWithdrawalAmount: 50000 }),
    });
    const result = applyConstantPercentage(
      { withdrawalPercent: 0.05, floorPercent: 0.9 },
      input,
    );
    expect(result.projectedExpenses).toBe(45000);
    expect(result.action).toBe("floor_applied");
  });
});

// ---------------------------------------------------------------------------
// Endowment
// ---------------------------------------------------------------------------

describe("endowment", () => {
  it("first year sets initial amount and pushes balance history", () => {
    const result = applyEndowment(
      { withdrawalPercent: 0.05, rollingYears: 10, floorPercent: 0.9 },
      makeInput(),
    );
    expect(result.projectedExpenses).toBe(50000);
    expect(result.updatedState.balanceHistory).toEqual([1000000]);
  });

  it("rolling average smooths a volatile sequence", () => {
    // 5-year history with volatility, current balance of 1.1M
    const history = [1000000, 900000, 1100000, 950000, 1050000];
    const input = makeInput({
      portfolioBalance: 1100000,
      crossYearState: stateWith({
        initialWithdrawalAmount: 50000,
        balanceHistory: history,
      }),
    });
    const result = applyEndowment(
      { withdrawalPercent: 0.05, rollingYears: 10, floorPercent: 0.9 },
      input,
    );
    // Rolling avg of 6 values: (1000k + 900k + 1100k + 950k + 1050k + 1100k) / 6 = 1016667
    const expectedAvg =
      (1000000 + 900000 + 1100000 + 950000 + 1050000 + 1100000) / 6;
    const expectedSpending = expectedAvg * 0.05;
    expect(result.projectedExpenses).toBeCloseTo(expectedSpending, 0);
    expect(result.action).toBeNull();
  });

  it("floor applies when rolling average is low", () => {
    const input = makeInput({
      portfolioBalance: 300000,
      crossYearState: stateWith({
        initialWithdrawalAmount: 50000,
        balanceHistory: [300000, 300000, 300000],
      }),
    });
    const result = applyEndowment(
      { withdrawalPercent: 0.05, rollingYears: 10, floorPercent: 0.9 },
      input,
    );
    // Avg of 4 values = 300k, 300k * 5% = 15k < floor of 45k
    expect(result.projectedExpenses).toBe(45000);
    expect(result.action).toBe("floor_applied");
  });
});

// ---------------------------------------------------------------------------
// Vanguard Dynamic
// ---------------------------------------------------------------------------

describe("vanguard_dynamic", () => {
  it("first year sets baseline (no clamping)", () => {
    const result = applyVanguardDynamic(
      { basePercent: 0.05, ceilingPercent: 0.05, floorPercent: 0.025 },
      makeInput(),
    );
    expect(result.projectedExpenses).toBe(50000);
    expect(result.updatedState.priorYearSpending).toBe(50000);
    expect(result.action).toBeNull();
  });

  it("ceiling clamps large increase", () => {
    const input = makeInput({
      portfolioBalance: 1500000, // raw = 75k, prior = 50k, ceiling = 50k * 1.05 = 52.5k
      crossYearState: stateWith({ priorYearSpending: 50000 }),
    });
    const result = applyVanguardDynamic(
      { basePercent: 0.05, ceilingPercent: 0.05, floorPercent: 0.025 },
      input,
    );
    // The ceiling holds real spending; CPI 2.5% is added on top.
    expect(result.projectedExpenses).toBeCloseTo(52500 * 1.025, 2);
    expect(result.action).toBe("ceiling_applied");
  });

  it("floor clamps large decrease", () => {
    const input = makeInput({
      portfolioBalance: 600000, // raw = 30k, prior = 50k, floor = 50k * 0.975 = 48.75k
      crossYearState: stateWith({ priorYearSpending: 50000 }),
    });
    const result = applyVanguardDynamic(
      { basePercent: 0.05, ceilingPercent: 0.05, floorPercent: 0.025 },
      input,
    );
    expect(result.projectedExpenses).toBeCloseTo(48750 * 1.025, 2);
    expect(result.action).toBe("floor_applied");
  });

  it("no clamping when within bounds", () => {
    const input = makeInput({
      portfolioBalance: 1020000, // raw = 51k, prior = 50k, within [48.75k, 52.5k]
      crossYearState: stateWith({ priorYearSpending: 50000 }),
    });
    const result = applyVanguardDynamic(
      { basePercent: 0.05, ceilingPercent: 0.05, floorPercent: 0.025 },
      input,
    );
    expect(result.projectedExpenses).toBeCloseTo(51000 * 1.025, 2);
    expect(result.action).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// RMD-Based Spending
// ---------------------------------------------------------------------------

describe("rmd_spending", () => {
  /** One owner aged `age` (RMD age 73) holding the whole balance. */
  const owner = (age: number, balance = 1000000) => ({
    age,
    portfolioBalance: balance,
    rmdOwners: () => [{ balance, age, startAge: 73 }],
  });

  it("pre-RMD age falls back to fixed spending", () => {
    const result = applyRmdSpending(
      { rmdMultiplier: 1.0 },
      makeInput(owner(65)),
    );
    expect(result.projectedExpenses).toBe(50000);
    expect(result.action).toBeNull();
  });

  it("age 73 uses IRS factor (26.5)", () => {
    const result = applyRmdSpending(
      { rmdMultiplier: 1.0 },
      makeInput(owner(73)),
    );
    // 1M / 26.5 = ~37735.85
    expect(result.projectedExpenses).toBeCloseTo(1000000 / 26.5, 0);
    expect(result.action).toBe("rmd_based");
  });

  it("multiplier scales the RMD amount", () => {
    const result = applyRmdSpending(
      { rmdMultiplier: 1.5 },
      makeInput(owner(73)),
    );
    expect(result.projectedExpenses).toBeCloseTo((1000000 / 26.5) * 1.5, 0);
  });

  it("age 90 uses factor 12.2", () => {
    const result = applyRmdSpending(
      { rmdMultiplier: 1.0 },
      makeInput(owner(90, 500000)),
    );
    expect(result.projectedExpenses).toBeCloseTo(500000 / 12.2, 0);
  });

  it("keeps the budget path through a formula year, with a loan's ending", () => {
    // Last year's budget 40,000; a line ending leaves 90%; CPI 2.5%:
    // 40,000 × 0.9 × 1.025 = 36,900, carried on, whatever the formula drew.
    const result = applyRmdSpending(
      { rmdMultiplier: 1.0 },
      makeInput({
        ...owner(74),
        projectedExpenses: 60000,
        expenseEndingFactor: 0.9,
        crossYearState: stateWith({
          decumulationYearCount: 2,
          rmdBudget: 40000,
        }),
      }),
    );
    expect(result.updatedState.rmdBudget).toBe(36900);
    expect(result.projectedExpenses).toBeCloseTo(1000000 / 25.5, 2);
  });

  it("a typed year sets the budget path", () => {
    const result = applyRmdSpending(
      { rmdMultiplier: 1.0 },
      makeInput({
        ...owner(65),
        hasBudgetOverride: true,
        projectedExpenses: 45000,
        crossYearState: stateWith({
          decumulationYearCount: 2,
          rmdBudget: 40000,
        }),
      }),
    );
    expect(result.projectedExpenses).toBe(45000);
    expect(result.updatedState.rmdBudget).toBe(45000);
  });
});

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

describe("applySpendingStrategy dispatcher", () => {
  it("fixed strategy passes through expenses unchanged", () => {
    const result = applySpendingStrategy("fixed", {}, makeInput());
    expect(result.projectedExpenses).toBe(50000);
    expect(result.action).toBeNull();
  });

  it("dispatches to constant_percentage", () => {
    const result = applySpendingStrategy(
      "constant_percentage",
      { withdrawalPercent: 0.05, floorPercent: 0.9 },
      makeInput(),
    );
    expect(result.projectedExpenses).toBe(50000); // first year: 1M * 5%
    expect(result.updatedState.initialWithdrawalAmount).toBe(50000);
  });

  it("dispatches to guyton_klinger", () => {
    const result = applySpendingStrategy(
      "guyton_klinger",
      {
        upperGuardrail: 0.8,
        lowerGuardrail: 1.2,
        increasePercent: 0.1,
        decreasePercent: 0.1,
        skipInflationAfterLoss: true,
      },
      makeInput(),
    );
    // First year: captures initial rate, no guardrail action
    expect(result.projectedExpenses).toBe(50000);
    expect(result.action).toBeNull();
    expect(result.updatedState.initialWithdrawalRate).toBe(0.05);
  });
});
