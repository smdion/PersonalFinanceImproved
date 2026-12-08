/**
 * Spending Decline (Morningstar Method 4): real spending falls by a fixed rate (2% from EBRI
 * data). SWR 5.0% (40/60 portfolio, 90% success, 30 years).
 */
import { roundToCents } from "../../../utils/math";
import type {
  SpendingStrategyInput,
  SpendingStrategyResult,
  SpendingDeclineParams,
} from "../types/spending-strategy";

export function applySpendingDecline(
  params: SpendingDeclineParams | Record<string, number | boolean>,
  input: SpendingStrategyInput,
): SpendingStrategyResult {
  const { crossYearState, projectedExpenses: carried } = input;
  const { annualDeclineRate } = params as SpendingDeclineParams;
  // decumulationYearCount is 0 on the first year (the orchestrator counts after the strategy).
  const yearCount = crossYearState.decumulationYearCount;

  // Each year carries last year's amount × (1 + CPI) × (1 − rate): with CPI 2.5% and rate 2%,
  // nominal grows ~0.45%/yr. Held as year 1's amount times this growth, so a trial's CPI path
  // compounds year by year (its rates aren't one rate to a power).
  const realDeclineFactor = (1 + input.cpiInflation) * (1 - annualDeclineRate);
  const growth =
    input.cpiGrowthSinceStart != null
      ? input.cpiGrowthSinceStart * Math.pow(1 - annualDeclineRate, yearCount)
      : Math.pow(realDeclineFactor, yearCount);

  // Year 1 and a typed year spend what they were given; the decline goes on from that amount.
  const first = crossYearState.initialWithdrawalAmount;
  if (first === null || input.hasBudgetOverride)
    return {
      projectedExpenses: carried,
      action: null,
      updatedState: { initialWithdrawalAmount: carried / growth },
    };

  // A loan paid off this year scales the amount carried (×1 leaves it to the cent).
  const base = first * input.expenseEndingFactor;
  return {
    projectedExpenses: roundToCents(base * growth),
    action: yearCount > 0 ? "decline" : null,
    updatedState: { initialWithdrawalAmount: base },
  };
}
