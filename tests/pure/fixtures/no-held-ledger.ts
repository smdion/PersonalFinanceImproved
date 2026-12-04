import { isTaxFreeBucket } from "@/lib/config/account-types";
import { PERF_CATEGORY_RETIREMENT } from "@/lib/config/display-labels";
import type { AccountBalances } from "@/lib/pure/accounts/account-balances.types";
import {
  initRothBasisState,
  type RothBasisState,
} from "@/lib/pure/accounts/roth-basis-tracking";
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import { syntheticOpeningParts } from "@/lib/pure/engine/opening-parts";
import { makeIndKey } from "@/lib/pure/engine/individual-accounts/ledger";
import { deriveBasisRankingInputs } from "@/lib/pure/engine/withdrawal-cost-ranking";

/** The parts a run with no account entered draws on, as the engine opens
 *  them: synthetic Retirement parts holding `accountBalance`, with no owner,
 *  each tax-free part's Roth basis seeded as the run's state seeds it, and
 *  their Portfolio-parented balances (none) as the year computes them. */
export function noHeldLedger(accountBalance: AccountBalances, year: number) {
  const indAccounts = syntheticOpeningParts(
    accountBalance,
    () => PERF_CATEGORY_RETIREMENT,
  );
  const indKey = makeIndKey();
  const indBasis = new Map<string, RothBasisState>();
  for (const ia of indAccounts)
    if (isTaxFreeBucket(ia.taxType))
      indBasis.set(
        indKey(ia),
        initRothBasisState(ia.rothBasisMeta ?? null, year),
      );
  const indBalance = new Map(
    indAccounts.map((ia) => [indKey(ia), ia.startingBalance]),
  );
  return {
    indAccounts,
    indKey,
    indBalance,
    indBasis,
    nonRetirement: computeNonRetirementExclusion(
      indAccounts,
      indBalance,
      indKey,
    ),
    year,
  };
}

/** A year with no Portfolio-parented money: the exclusion routing and the
 *  RMD take when every part is Retirement money. */
export function noPortfolioMoney() {
  return computeNonRetirementExclusion([], new Map(), makeIndKey());
}

/** Bracket filling's ranking inputs for `accountBalance` on those parts in
 *  `year`, as the year's routing derives them. Brokerage is priced at
 *  `brokerageBasisRatio` (all gain unless stated). */
export function noHeldRanking(
  accountBalance: AccountBalances,
  year: number,
  brokerageBasisRatio = 0,
) {
  return deriveBasisRankingInputs({
    brokerageBasisRatio,
    ...noHeldLedger(accountBalance, year),
  });
}
