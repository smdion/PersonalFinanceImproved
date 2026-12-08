/**
 * RMD-Based Spending (Morningstar Method 2): the IRS RMD factor for the age times a multiplier;
 * fixed-real spending before RMD age. SWR 5.4% (40/60 portfolio, 90% success, 30 years).
 */
import { roundToCents } from "../../../utils/math";
import {
  getRmdFactor,
  UNIFORM_LIFETIME_TABLE,
} from "../../../config/rmd-tables";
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
  const { rmdMultiplier } = params as RmdSpendingParams;
  const owners = input.rmdOwners();

  // Before the first owner's RMD age: inflation-adjusted budget spending. The orchestrator skips
  // inflation for this strategy and projectedExpenses carries last year's output, so apply one
  // year of CPI here; a figure typed for the year is kept.
  if (!owners.some((o) => o.age >= o.startAge)) {
    const yearCount = input.crossYearState.decumulationYearCount;
    const inflated =
      yearCount > 0 && !input.hasBudgetOverride
        ? roundToCents(input.projectedExpenses * (1 + input.cpiInflation))
        : input.projectedExpenses;
    return {
      projectedExpenses: inflated,
      action: null,
      updatedState: {},
    };
  }

  // spending = Σ each owner's balance / their uniform lifetime factor × multiplier
  const drawn = owners.reduce((sum, o) => sum + o.balance / ownFactor(o), 0);
  const spending = roundToCents(drawn * rmdMultiplier);

  return {
    projectedExpenses: spending,
    amountKind: "portfolio_withdrawal",
    action: "rmd_based",
    updatedState: {},
  };
}

/** Table III's first age: an owner younger than it reads its row. */
const TABLE_FIRST_AGE = Math.min(
  ...Object.keys(UNIFORM_LIFETIME_TABLE).map(Number),
);

/** An owner's Table III divisor at their age (no spouse table: this sizes spending, not the
 *  legal RMD). An owner short of their RMD age once another has started reads it too. */
function ownFactor(owner: RmdOwnerShare): number {
  const age = Math.max(owner.age, TABLE_FIRST_AGE);
  const factor = getRmdFactor(age, null);
  if (factor === null) throw new Error(`no Table III divisor at age ${age}`);
  return factor;
}
