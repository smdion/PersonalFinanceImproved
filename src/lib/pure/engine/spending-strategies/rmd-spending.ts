/**
 * RMD-Based Spending (Morningstar Method 2), per owner: from their RMD age, their balance ÷ the
 * IRS factor times a multiplier; before it, their share of the budget, fixed real. SWR 5.4%
 * (40/60 portfolio, 90% success, 30 years).
 */
import { roundToCents, safeDivide } from "../../../utils/math";
import { getRmdFactor } from "../../../config/rmd-tables";
import type {
  SpendingStrategyInput,
  SpendingStrategyResult,
  RmdSpendingParams,
  RmdOwnerShare,
} from "../types/spending-strategy";

export function applyRmdSpending(
  params: RmdSpendingParams | Record<string, number | boolean>,
  input: SpendingStrategyInput,
): SpendingStrategyResult {
  const { rmdMultiplier, ssInAmount } = params as RmdSpendingParams;
  const owners = input.rmdOwners();
  const budget = budgetPath(input);
  const updatedState = { rmdBudget: budget };
  const started = (o: RmdOwnerShare) => o.age >= o.startAge;

  if (!owners.some(started))
    return { projectedExpenses: budget, action: null, updatedState };

  // Each owner from their own RMD age: balance ÷ Table III at their age, × the multiplier.
  // Before it: their share of the retirement balance (equal when none holds any) × the budget,
  // less the Social Security that pays part of it before RMD age, as this year's draw has it on top.
  const total = owners.reduce((sum, o) => sum + o.balance, 0);
  const share = (o: RmdOwnerShare) =>
    safeDivide(o.balance, total, 1 / owners.length);
  const drawn = owners.reduce(
    (sum, o) => (started(o) ? sum + o.balance / ownFactor(o) : sum),
    0,
  );
  const netBudget =
    ssInAmount === true ? budget : Math.max(0, budget - input.ssIncome);
  const budgeted = owners.reduce(
    (sum, o) => (started(o) ? sum : sum + netBudget * share(o)),
    0,
  );

  return {
    projectedExpenses: roundToCents(drawn * rmdMultiplier + budgeted),
    amountKind: "portfolio_withdrawal",
    action: "rmd_based",
    updatedState,
  };
}

/** The Retirement budget for the year: a typed figure, else last year's budget grown by one year
 *  of CPI (the orchestrator skips inflation for this strategy), on its own track. With no
 *  track yet (a direct caller), last year's amount is the budget. */
function budgetPath(input: SpendingStrategyInput): number {
  const { decumulationYearCount, rmdBudget } = input.crossYearState;
  if (decumulationYearCount === 0 || input.hasBudgetOverride)
    return input.projectedExpenses;
  const last =
    rmdBudget === null
      ? input.projectedExpenses
      : rmdBudget * input.expenseEndingFactor;
  return roundToCents(last * (1 + input.cpiInflation));
}

/** An owner's Table III divisor at their age, from their RMD age (no spouse table: this sizes
 *  spending, not the legal RMD). */
function ownFactor(owner: RmdOwnerShare): number {
  const factor = getRmdFactor(owner.age, null);
  if (factor === null)
    throw new Error(`no Table III divisor at age ${owner.age}`);
  return factor;
}
