import {
  getAccountTypeConfig,
  getEngineCategories,
  isTaxFreeBucket,
  type AccountCategory,
  type ParentCategory,
} from "../../config/account-types";
import type { PortfolioTaxType } from "../../config/enum-values";
import { PERF_CATEGORY_RETIREMENT } from "../../config/display-labels";
import { SPLIT_TAX_TYPES } from "../../config/tax-treatment-buckets";
import type {
  AccountBalances,
  IndividualAccountInput,
} from "../accounts/account-balances.types";

/**
 * Parts with no real account behind them, holding the given per-category
 * balances: each category's tax parts, with no owner, its money parented by
 * `parentOf` (one parent per category: the synthetic key has none).
 */
export function syntheticOpeningParts(
  byCategory: AccountBalances,
  parentOf: (category: AccountCategory) => ParentCategory,
): IndividualAccountInput[] {
  return getEngineCategories().flatMap((category) => {
    const balance = byCategory[category];
    const { displayLabel, taxBucketKey } = getAccountTypeConfig(category);
    const part = (
      taxType: PortfolioTaxType,
      money: number,
      basis?: number,
    ) => ({
      name: displayLabel,
      category,
      taxType,
      startingBalance: money,
      ...(basis != null ? { startingBasis: basis } : {}),
      parentCategory: parentOf(category),
      origin: "synthetic" as const,
    });
    if (balance.structure === "roth_traditional")
      return SPLIT_TAX_TYPES.map((taxType) =>
        part(
          taxType,
          isTaxFreeBucket(taxType) ? balance.roth : balance.traditional,
        ),
      );
    if (balance.structure === "single_bucket")
      return [part(taxBucketKey, balance.balance)];
    return [part(taxBucketKey, balance.balance, balance.basis)];
  });
}

/** The run's opening parts: the held accounts, or with none (nothing entered
 *  yet) synthetic parts holding the per-category money as Retirement money. */
export function openingParts(
  held: IndividualAccountInput[],
  byCategory: AccountBalances,
): IndividualAccountInput[] {
  return held.length > 0
    ? held
    : syntheticOpeningParts(byCategory, () => PERF_CATEGORY_RETIREMENT);
}
