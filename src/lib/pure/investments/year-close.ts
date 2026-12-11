/** Closing a Performance year: which accounts seed next year, and the
 *  year's net worth row values and portfolio total. Pure. */
import { toNumber } from "@/lib/utils/numbers";
import { sumBy } from "@/lib/utils/math";

/** Minimal account shape for next-year seeding decisions. */
type SeedableAccount = {
  isActive: boolean;
  performanceAccountId: number | null;
};

/**
 * Filter finalized accounts to determine which should be seeded into the next year.
 * Only active accounts whose master record is also active qualify.
 */
export function filterAccountsForNextYear<T extends SeedableAccount>(
  finalizedAccounts: T[],
  activeMasterIds: Set<number>,
): T[] {
  return finalizedAccounts.filter((a) => {
    if (!a.isActive) return false;
    if (a.performanceAccountId && !activeMasterIds.has(a.performanceAccountId))
      return false;
    return true;
  });
}

/** Build a dedup key set for account_performance rows. */
export function buildAccountKeys(
  accounts: {
    institution: string;
    accountLabel: string;
    ownerPersonId: number | null;
  }[],
): Set<string> {
  return new Set(
    accounts.map(
      (a) => `${a.institution}:${a.accountLabel}:${a.ownerPersonId ?? ""}`,
    ),
  );
}

/** The net worth values structure for a finalized year. */
type NetWorthValues = {
  yearEndDate: string;
  grossIncome: string;
  portfolioTotal: string;
  cash: string;
  houseValue: string;
  otherAssets: string;
  mortgageBalance: string;
  otherLiabilities: string;
  propertyTaxes: string | null;
};

/**
 * Assemble the net worth row values from component data.
 * Pure aggregation — no DB access needed.
 */
export function assembleNetWorthValues(data: {
  yearEndDate: string;
  grossIncome: number;
  portfolioTotal: number;
  cash: number;
  houseValue: number;
  otherAssets: number;
  mortgageBalance: number;
  otherLiabilities: number;
  homeImprovements: number;
  propertyTaxes: number;
}): NetWorthValues {
  return {
    yearEndDate: data.yearEndDate,
    grossIncome: data.grossIncome.toFixed(2),
    portfolioTotal: data.portfolioTotal.toFixed(2),
    cash: data.cash.toFixed(2),
    houseValue: data.houseValue.toFixed(2),
    otherAssets: data.otherAssets.toFixed(2),
    mortgageBalance: data.mortgageBalance.toFixed(2),
    otherLiabilities: data.otherLiabilities.toFixed(2),
    propertyTaxes:
      data.propertyTaxes > 0 ? data.propertyTaxes.toFixed(2) : null,
  };
}

/**
 * Compute portfolio total from finalized account rows.
 */
export function computePortfolioTotal(
  accounts: { endingBalance: string | null }[],
): number {
  return sumBy(accounts, (a) => toNumber(a.endingBalance));
}
