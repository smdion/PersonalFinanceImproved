/** The per-account ledger (`indBalance`, composite key → balance): keys,
 *  credits, the year's growth and tracked Roth basis. */
import type { IndividualAccountInput } from "../../accounts/account-balances.types";
import { roundToCents } from "../../../utils/math";
import { getAccountTypeConfig } from "../../../config/account-types";
import { accountIdKeyOf, type IndKeyFn } from "../../accounts/account-part";
import {
  accrueContributionBasis,
  drawFromBasis,
  applyBasisDraw,
  type RothBasisState,
  type BasisDraw,
} from "@/lib/pure/accounts/roth-basis-tracking";

/** The ledger's key function: each account part's id key (`accountIdKeyOf`). */
export function makeIndKey(): IndKeyFn {
  return accountIdKeyOf;
}

/** Adds `amount` to account `account` in each of the year's maps `into`
 *  (its contributions, balance, and the source the amount came from). */
export function credit(
  account: string,
  amount: number,
  into: Map<string, number>[],
): void {
  for (const map of into) map.set(account, (map.get(account) ?? 0) + amount);
}

/** A spec's key: its identity, its contribution account's id. */
export function specKeyOf(spec: { contributionAccountId: number }): string {
  return `spec:${spec.contributionAccountId}`;
}

/**
 * Apply growth to individual account balances.
 * Lands each grown part in `landed` (`indBalance`). Returns per-account growth.
 */
export function applyIndividualGrowth(
  indAccounts: IndividualAccountInput[],
  indKey: IndKeyFn,
  indBalance: Map<string, number>,
  effectiveReturn: number,
  clampNegative: boolean = false,
  landed: Map<string, number> = indBalance,
): Map<string, number> {
  const growthMap = new Map<string, number>();
  for (const ia of indAccounts) {
    const k = indKey(ia);
    const held = (landed.has(k) ? landed : indBalance).get(k) ?? 0;
    const prevBalance = clampNegative ? Math.max(0, held) : held;
    const growth = roundToCents(prevBalance * effectiveReturn);
    growthMap.set(k, growth);
    landed.set(k, roundToCents(prevBalance + growth));
  }
  return growthMap;
}

// Tracked Roth basis: thin per-account loops that branch on rothOrderingRules
// and delegate all basis math to @/lib/pure/accounts/roth-basis-tracking.

/**
 * Grows tracked basis by this year's contributions (`indContributions` excludes employer match).
 * Mutates `indBasis`; accounts with no entry (non-Roth) are skipped.
 */
export function accrueIndividualBasis(
  indAccounts: IndividualAccountInput[],
  indKey: IndKeyFn,
  indBasis: Map<string, RothBasisState>,
  indContributions: Map<string, number>,
): void {
  for (const ia of indAccounts) {
    const k = indKey(ia);
    const state = indBasis.get(k);
    if (!state) continue;
    const contribution = indContributions.get(k) ?? 0;
    indBasis.set(k, accrueContributionBasis(state, contribution));
  }
}

/**
 * Depletes tracked basis by the basis share of each withdrawal (`rothOrderingRules`). Run after
 * `distributeWithdrawals`. Mutates `indBasis`; returns the `BasisDraw`s (`roth.drawn`).
 */
export function depleteIndividualBasis(input: {
  indAccounts: IndividualAccountInput[];
  indKey: IndKeyFn;
  indBasis: Map<string, RothBasisState>;
  preWithdrawalBalance: ReadonlyMap<string, number>;
  withdrawals: Map<string, number>;
}): Map<string, BasisDraw> {
  const { indAccounts, indKey, indBasis, preWithdrawalBalance, withdrawals } =
    input;
  const draws = new Map<string, BasisDraw>();
  for (const ia of indAccounts) {
    const k = indKey(ia);
    const state = indBasis.get(k);
    if (!state) continue;
    const withdrawal = withdrawals.get(k) ?? 0;
    if (withdrawal <= 0) continue;
    const orderingRule = getAccountTypeConfig(ia.category).rothOrderingRules;
    if (orderingRule !== "basis_first" && orderingRule !== "pro_rata") continue;
    const draw = drawFromBasis({
      state,
      orderingRule,
      balanceBeforeWithdrawal: preWithdrawalBalance.get(k) ?? 0,
      withdrawal,
    });
    draws.set(k, draw);
    indBasis.set(k, applyBasisDraw(state, draw));
  }
  return draws;
}
