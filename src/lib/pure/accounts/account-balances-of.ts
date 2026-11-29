/** The account balances a set of account-part records holds. */
import {
  buildCategoryRecord,
  getAccountTypeConfig,
  isTaxFreeBucket,
} from "@/lib/config/account-types";
import { roundToCents } from "@/lib/utils/math";
import type {
  AccountBalances,
  IndividualAccountYearBalance,
} from "./account-balances.types";

type BalanceRecord = Pick<
  IndividualAccountYearBalance,
  "category" | "taxType" | "balance" | "costBasis"
>;

/** Each category's money in the records, in whole cents: a Roth-split
 *  category's by side (its Roth side the tax-free records), a brokerage
 *  category's with its basis. */
export function accountBalancesOf(
  records: readonly BalanceRecord[],
): AccountBalances {
  const sum = (of: BalanceRecord[], pick: (r: BalanceRecord) => number) =>
    roundToCents(of.reduce((total, r) => total + pick(r), 0));
  const balanceOf = (of: BalanceRecord[]) => sum(of, (r) => r.balance);
  return buildCategoryRecord((category) => {
    const own = records.filter((r) => r.category === category);
    const { balanceStructure } = getAccountTypeConfig(category);
    if (balanceStructure === "roth_traditional")
      return {
        structure: "roth_traditional",
        traditional: balanceOf(own.filter((r) => !isTaxFreeBucket(r.taxType))),
        roth: balanceOf(own.filter((r) => isTaxFreeBucket(r.taxType))),
      };
    if (balanceStructure === "basis_tracking")
      return {
        structure: "basis_tracking",
        balance: balanceOf(own),
        basis: sum(own, (r) => r.costBasis!),
      };
    return { structure: "single_bucket", balance: balanceOf(own) };
  });
}
