// Performance labels: the performance page's categories, their order and
// rollups, and the cash-basis Gain/Loss.

/**
 * Performance display category config — maps account types to performance page groupings.
 * "401k/IRA" covers 401k, 403b, and IRA accounts.
 */
const PERF_CATEGORY_MAP: Record<string, string> = {
  brokerage: "Brokerage",
  hsa: "HSA",
};

/** Default performance category for account types not in PERF_CATEGORY_MAP. */
export const PERF_CATEGORY_DEFAULT = "401k/IRA";

/** Performance category for brokerage accounts. */
export const PERF_CATEGORY_BROKERAGE = "Brokerage";

/** Performance category for HSA accounts. */
export const PERF_CATEGORY_HSA = "HSA";

/** Performance category for the combined Portfolio view. */
export const PERF_CATEGORY_PORTFOLIO = "Portfolio";

/** A performance category's tab name, where it isn't the category itself. */
export const PERFORMANCE_TAB_LABEL: Partial<Record<string, string>> = {
  [PERF_CATEGORY_PORTFOLIO]: "All accounts",
};

/** Performance category for the combined Retirement rollup. */
export const PERF_CATEGORY_RETIREMENT = "Retirement";

/** Canonical display order for performance categories (tabs, finalize modal, etc.). */
export const PERF_CATEGORY_DISPLAY_ORDER = [
  PERF_CATEGORY_PORTFOLIO,
  PERF_CATEGORY_RETIREMENT,
  PERF_CATEGORY_DEFAULT,
  PERF_CATEGORY_BROKERAGE,
  PERF_CATEGORY_HSA,
] as const;

/** Union of all valid performance-category display strings. */
export type PerfCategory = (typeof PERF_CATEGORY_DISPLAY_ORDER)[number];

/** Derive performance page display category from accountType string. */
export function accountTypeToPerformanceCategory(
  accountType: string | null,
): string {
  return (
    (accountType && PERF_CATEGORY_MAP[accountType]) ?? PERF_CATEGORY_DEFAULT
  );
}

/**
 * Performance categories whose accounts are entirely Retirement-parentCategory.
 * Brokerage is excluded because it spans both Retirement and Portfolio goals.
 */
export const FULLY_RETIREMENT_PERF_CATEGORIES = [
  PERF_CATEGORY_DEFAULT,
  PERF_CATEGORY_HSA,
] as const;

/** Parent-category rollup names used in performance data. */
export const PARENT_CATEGORY_ROLLUPS = ["Retirement", "Portfolio"] as const;

/** A rollup row (Retirement, Portfolio): a sum of the account-type categories. */
export function isRollupCategory(category: string): boolean {
  return PARENT_CATEGORY_ROLLUPS.some((r) => r === category);
}

/** A Performance category row holding money no account row of its year counts
 *  (the summary's `uncountedByAccounts`): its badge and what the badge says. */
export const UNCOUNTED_ROW_LABEL = "No accounts";
export const UNCOUNTED_ROW_HELP =
  "No accounts count in this category this year. If an account changed type, set this row to zero.";

/** A save refused for a performance account not among the household's;
 *  `saved` names what isn't saved. */
export function performanceAccountNotFoundRefusal(saved: string): string {
  return `The performance account chosen isn't among the household's accounts, so ${saved} isn't saved. Choose one of the household's accounts.`;
}

/** HelpTip for the cash-basis annotation (gainLoss + employer contributions) on a
 *  discount-kind account such as ESPP, where the employer amount is a discount, not cash. */
export const CASH_BASIS_HELP =
  "vs. cash paid — ESPP shares are purchased at a discount, so this figure measures against what was actually paid rather than full market value.";

/** Combine a Gain/Loss figure with the discount-only portion of employer
 *  contributions to get the cash-basis Gain/Loss. */
export function combineCashBasisGainLoss(
  gainLoss: number,
  discountEmployerSum: number,
): number {
  return gainLoss + discountEmployerSum;
}
