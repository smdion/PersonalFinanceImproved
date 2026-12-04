/** A Performance category row that holds money no account row of its year
 *  counts, in a year other account rows fill: an account's type change can
 *  leave one, and a stored row can't say whether accounts built it. */
import { HALF_CENT } from "@/lib/constants";
import { isRollupCategory } from "@/lib/config/display-labels";
import { getEffectiveCategory, type AnnualCategory } from "./annual-rollups";

const MONEY_FIELDS = [
  "beginningBalance",
  "totalContributions",
  "yearlyGainLoss",
  "endingBalance",
  "employerContributions",
  "distributions",
  "fees",
  "rollovers",
] as const;

type PageRow = Record<(typeof MONEY_FIELDS)[number], number> & {
  year: number;
  category: AnnualCategory;
  isFinalized: boolean;
};

type AccountYearRow = Parameters<typeof getEffectiveCategory>[0] & {
  year: number;
};

/** Each row with `uncountedByAccounts`: an unfinalized account-type category
 *  row holding money, in a year with account rows but none of its category. */
export function flagUncountedRows<R extends PageRow>(
  rows: readonly R[],
  accounts: readonly AccountYearRow[],
  performanceLookups: Parameters<typeof getEffectiveCategory>[1],
): (R & { uncountedByAccounts: boolean })[] {
  const key = (year: number, category: AnnualCategory) => `${year}:${category}`;
  const counted = new Set(
    accounts.map((a) =>
      key(a.year, getEffectiveCategory(a, performanceLookups)),
    ),
  );
  const accountYears = new Set(accounts.map((a) => a.year));
  return rows.map((r) => ({
    ...r,
    uncountedByAccounts:
      !isRollupCategory(r.category) &&
      !r.isFinalized &&
      accountYears.has(r.year) &&
      !counted.has(key(r.year, r.category)) &&
      MONEY_FIELDS.some((f) => Math.abs(r[f]) >= HALF_CENT),
  }));
}
