/**
 * A Roth conversion's per-account side: each category's share moves from its
 * Retirement-parented Traditional parts to their Roth parts, and its tax comes
 * from the Retirement brokerage's.
 */
import type { AccountCategory } from "../../../config/account-types";
import { isRetirementMoney } from "../../../config/account-types";
import type { IndividualAccountInput } from "../../accounts/account-balances.types";
import type { IndKeyFn } from "@/lib/pure/accounts/account-part";
import { roundToCents } from "../../../utils/math";
import { followDrawsOnCopies, type BrokerageBasis } from "../brokerage-basis";
import { ROTH_SPLIT_PARTS } from "../../../config/tax-treatment-buckets";
import { debitByBalance } from "./debit-by-balance";
import {
  addConversionBasis,
  type RothBasisState,
} from "@/lib/pure/accounts/roth-basis-tracking";

/** The account parts a conversion moves money on, their balances, each
 *  brokerage part's basis, and each Roth part's tracked basis, which a
 *  conversion enters as `year`'s layer (its own five-year clock). */
export type ConversionParts = {
  accounts: readonly IndividualAccountInput[];
  balances: Map<string, number>;
  keyOf: IndKeyFn;
  basis: BrokerageBasis;
  rothBasis: Map<string, RothBasisState>;
  year: number;
};

/** A category's Retirement-parented account parts. */
function retirementParts(
  parts: ConversionParts,
  category: AccountCategory,
): IndividualAccountInput[] {
  return parts.accounts.filter(
    (ia) => ia.category === category && isRetirementMoney(ia.parentCategory),
  );
}

/** Each `categoryShare` comes from its Retirement-parented Traditional parts
 *  by balance, and each part's converted money lands on the same account's
 *  Roth part and its basis, which the opening state declares (a missing one throws). */
export function debitConvertedParts(
  parts: ConversionParts,
  categoryShare: Map<AccountCategory, number>,
): void {
  const { balances, keyOf } = parts;
  for (const [category, amount] of categoryShare) {
    if (amount <= 0) continue;
    const traditional = retirementParts(parts, category).filter(
      (ia) => ia.taxType === ROTH_SPLIT_PARTS.traditional,
    );
    const before = traditional.map((ia) =>
      Math.max(0, balances.get(keyOf(ia)) ?? 0),
    );
    debitByBalance(parts, traditional, amount);
    traditional.forEach((ia, i) => {
      const moved = roundToCents(before[i]! - (balances.get(keyOf(ia)) ?? 0));
      if (moved <= 0) return;
      const roth = keyOf({ ...ia, taxType: ROTH_SPLIT_PARTS.roth });
      // A declared Roth part always has tracked basis: one lookup proves both.
      const basis = parts.rothBasis.get(roth);
      if (!basis)
        throw new Error(
          `Roth conversion: "${ia.name}" (${ia.category}) has no Roth part to receive it`,
        );
      balances.set(roth, roundToCents((balances.get(roth) ?? 0) + moved));
      parts.rothBasis.set(roth, addConversionBasis(basis, parts.year, moved));
    });
  }
}

/** The conversion's tax, from the overflow category's Retirement-parented
 *  accounts by balance, each giving up basis at its own ratio (average
 *  cost, IRC 1012). */
export function payConversionTaxFromParts(
  parts: ConversionParts,
  category: AccountCategory,
  tax: number,
): void {
  const { accounts, keyOf, balances, basis } = parts;
  followDrawsOnCopies(accounts, keyOf, balances, basis, (b) =>
    debitByBalance(
      { balances: b, keyOf },
      retirementParts(parts, category),
      tax,
    ),
  ).land();
}
