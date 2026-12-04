/**
 * Roth distribution taxability: how much of each account's already-drawn `growthDrawn` (from
 * roth-basis-tracking.ts) is taxable. "Qualified" is 59½ (`AGE_RULES.penaltyFree`, by month),
 * not the 5-year rule; Rule of 55 waives only the penalty, so it's not used.
 */
import type { BasisDraw } from "@/lib/pure/accounts/roth-basis-tracking";
import { shareOfYearBeforeAge, type Birth } from "@/lib/pure/household/age";
import { roundToCents } from "@/lib/utils/math";

type RothTaxSplit = {
  /** Growth drawn before the owner's 59½ (a distribution that isn't
   *  qualified) — ordinary income. */
  taxableGrowth: number;
  /** Everything else withdrawn from Roth this year — contribution basis,
   *  conversion basis, and growth from qualified distributions. */
  taxFreeAmount: number;
  /** Per-account breakdown, for the UI disclosure and fixture assertions. */
  byKey: Map<string, { taxableGrowth: number; qualified: boolean }>;
};

/** The share of this owner's draws this year made before 59½, whose growth is
 *  not a qualified distribution; none for a joint account (no owner). */
function shareBeforeQualified(
  ownerBirth: Birth | undefined,
  year: number,
): number {
  return ownerBirth ? shareOfYearBeforeAge(ownerBirth, "penaltyFree", year) : 0;
}

/** A Roth distribution's growth is tax-free for this owner all this year. */
export function isQualifiedRothOwner(
  ownerBirth: Birth | undefined,
  year: number,
): boolean {
  return shareBeforeQualified(ownerBirth, year) === 0;
}

/**
 * Splits this year's Roth withdrawals (BasisDraws) into taxable growth vs tax-free, per account
 * and in total. No `ownerBirth` (joint) counts as qualified, as in `eligibility.ts`.
 */
export function splitRothWithdrawalForTax(input: {
  accounts: { indKey: string; ownerBirth?: Birth }[];
  draws: Map<string, BasisDraw>;
  year: number;
}): RothTaxSplit {
  const { accounts, draws, year } = input;
  const byKey = new Map<
    string,
    { taxableGrowth: number; qualified: boolean }
  >();
  let taxableGrowth = 0;
  let taxFreeAmount = 0;

  for (const account of accounts) {
    const draw = draws.get(account.indKey);
    if (!draw) continue;
    // The year's draws are spread evenly over its months.
    const share = shareBeforeQualified(account.ownerBirth, year);
    const qualified = share === 0;
    const accountTaxableGrowth = roundToCents(draw.growthDrawn * share);
    const accountTaxFree =
      draw.contributionDrawn +
      draw.conversionDrawn +
      (draw.growthDrawn - accountTaxableGrowth);
    byKey.set(account.indKey, {
      taxableGrowth: accountTaxableGrowth,
      qualified,
    });
    taxableGrowth += accountTaxableGrowth;
    taxFreeAmount += accountTaxFree;
  }

  return {
    taxableGrowth: roundToCents(taxableGrowth),
    taxFreeAmount: roundToCents(taxFreeAmount),
    byKey,
  };
}
