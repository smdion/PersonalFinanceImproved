/** The brokerages of each parent: the ramp lands in the Portfolio ones; overflow
 *  and reinvested RMD money in the Retirement ones. */
import {
  getAllCategories,
  isOverflowTarget,
  moneyParent,
  type ParentCategory,
} from "@/lib/config/account-types";
import {
  PERF_CATEGORY_PORTFOLIO,
  PERF_CATEGORY_RETIREMENT,
} from "@/lib/config/display-labels";
import type { IndividualAccountInput } from "./account-balances.types";

type RampAccount = Pick<
  IndividualAccountInput,
  "category" | "origin" | "parentCategory"
>;

/** A brokerage (the overflow target) holding `parent`'s money (`moneyParent`). */
function isBrokerageOf(
  parent: ParentCategory,
  category: string,
  parentCategory: string | undefined,
): boolean {
  return (
    getAllCategories().some((c) => c === category && isOverflowTarget(c)) &&
    moneyParent(parentCategory) === parent
  );
}

/** A Portfolio brokerage: where the ramp lands. */
export function isPortfolioBrokerage(
  category: string,
  parentCategory: string | undefined,
): boolean {
  return isBrokerageOf(PERF_CATEGORY_PORTFOLIO, category, parentCategory);
}

/** A Retirement brokerage: where overflow and reinvested RMD money land. */
export function isRetirementBrokerage(
  category: string,
  parentCategory: string | undefined,
): boolean {
  return isBrokerageOf(PERF_CATEGORY_RETIREMENT, category, parentCategory);
}

/**
 * The ramp's brokerages: the real Portfolio ones when there are any, else
 * the projected Portfolio one the opening parts declare for a ramp. Never a
 * Retirement brokerage: throws when no Portfolio brokerage is there.
 */
export function rampBrokerages<T extends RampAccount>(
  accounts: readonly T[],
): T[] {
  const portfolio = accounts.filter((a) =>
    isPortfolioBrokerage(a.category, a.parentCategory),
  );
  if (portfolio.length === 0)
    throw new Error("A brokerage ramp has no Portfolio brokerage to land in");
  const real = portfolio.filter((a) => a.origin !== "projected");
  return real.length > 0 ? real : portfolio;
}
