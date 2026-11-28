import type { AccountBalances, TaxBuckets } from "./account-balances.types";
import { getAllCategories } from "@/lib/config/account-types";
import {
  emptyTaxBucketMap,
  taxTypeOnSide,
} from "@/lib/config/tax-treatment-buckets";
import { roundToCents } from "@/lib/utils/math";

/** The tax buckets the categories hold: each category's money in the bucket
 *  its side books to, and the brokerage categories' basis. */
export function taxBucketsOf(accountBalance: AccountBalances): TaxBuckets {
  const buckets: TaxBuckets = { ...emptyTaxBucketMap(), afterTaxBasis: 0 };
  for (const category of getAllCategories()) {
    const balance = accountBalance[category];
    if (balance.structure === "roth_traditional") {
      buckets[taxTypeOnSide(category, "traditional")] += balance.traditional;
      buckets[taxTypeOnSide(category, "roth")] += balance.roth;
      continue;
    }
    buckets[taxTypeOnSide(category, undefined)] += balance.balance;
    if (balance.structure === "basis_tracking")
      buckets.afterTaxBasis += balance.basis;
  }
  for (const [bucket, value] of Object.entries(buckets))
    Reflect.set(buckets, bucket, roundToCents(value));
  return buckets;
}
