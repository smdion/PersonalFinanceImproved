/** Where the brokerage ramp lands: it is Portfolio saving. */
import {
  getAllCategories,
  isOverflowTarget,
  isRetirementMoney,
} from "@/lib/config/account-types";
import type { IndividualAccountInput } from "./account-balances.types";

type RampAccount = Pick<
  IndividualAccountInput,
  "category" | "origin" | "parentCategory"
>;

/** A Portfolio brokerage: where the ramp lands. */
export function isPortfolioBrokerage(
  category: string,
  parentCategory: string | undefined,
): boolean {
  return (
    getAllCategories().some((c) => c === category && isOverflowTarget(c)) &&
    !isRetirementMoney(parentCategory)
  );
}

/** A Retirement brokerage: where overflow and reinvested RMD money land. */
export function isRetirementBrokerage(
  category: string,
  parentCategory: string | undefined,
): boolean {
  return (
    getAllCategories().some((c) => c === category && isOverflowTarget(c)) &&
    isRetirementMoney(parentCategory)
  );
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
