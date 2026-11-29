import { buildCategoryRecord, zeroBalance } from "../../config/account-types";
import { emptyTaxBucketMap } from "../../config/tax-treatment-buckets";
import { roundToCents } from "../../utils/math";
import { categorySide } from "./category-side";
import type {
  AccountBalances,
  IndividualAccountInput,
  TaxBuckets,
} from "./account-balances.types";

/** A part's money as its opening totals read it. */
export type OpeningMoney = Pick<
  IndividualAccountInput,
  "category" | "taxType" | "startingBalance" | "startingBasis"
>;

/** The tax buckets and per-category balances the parts hold, by the payload's
 *  rules: a part's tax type picks its bucket; a Roth-capable category books
 *  Roth parts as Roth, others Traditional; basis is the parts'. */
export function openingTotals(parts: readonly OpeningMoney[]): {
  balances: TaxBuckets;
  accountBalance: AccountBalances;
} {
  const accountBalance = buildCategoryRecord(zeroBalance);
  const balances: TaxBuckets = { ...emptyTaxBucketMap(), afterTaxBasis: 0 };
  for (const ia of parts) {
    const { startingBalance: money, category, taxType } = ia;
    const balance = accountBalance[category];
    balances[taxType] += money;
    if (balance.structure !== "roth_traditional") balance.balance += money;
    else if (categorySide(category, taxType) === "roth") balance.roth += money;
    else balance.traditional += money;
    if (balance.structure !== "basis_tracking" || ia.startingBasis == null)
      continue;
    balances.afterTaxBasis += ia.startingBasis;
    if (ia.startingBasis > 0) balance.basis += ia.startingBasis;
  }
  for (const balance of Object.values(accountBalance))
    for (const [k, v] of Object.entries(balance))
      if (typeof v === "number") Reflect.set(balance, k, roundToCents(v));
  for (const [k, v] of Object.entries(balances))
    Reflect.set(balances, k, roundToCents(v));
  return { balances, accountBalance };
}
