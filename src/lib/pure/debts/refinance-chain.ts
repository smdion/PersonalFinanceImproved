/** A refinance chain: the loans an active loan refinanced, walked back by `refinancedFromId`,
 *  and the months it saved against the chain's first loan run to its full term. */
import type {
  LoanRefinance,
  MortgageLoanInput,
  MortgageLoanResult,
} from "./mortgage.types";

/** The loan's chain, oldest first and ending with it. A gone predecessor ends the walk, and an
 *  active one too: the first loan is inactive. Empty for a lone loan or a cycle (no first loan). */
export function refinanceChain(
  loans: readonly MortgageLoanInput[],
  loanId: number,
): number[] {
  const chain = [loanId];
  let from = loans.find((l) => l.id === loanId)?.refinancedFromId;
  for (;;) {
    const prior = loans.find((l) => l.id === from && !l.isActive);
    if (!prior) break;
    if (chain.includes(prior.id)) return [];
    chain.unshift(prior.id);
    from = prior.refinancedFromId;
  }
  return chain.length > 1 ? chain : [];
}

/** An active loan's refinance figures, or undefined when it refinanced no loan. Months saved:
 *  the first loan's full-term months left less this loan's; the extras' are its months ahead. */
export function loanRefinance(
  active: MortgageLoanResult,
  chain: number[],
  historical: readonly MortgageLoanResult[],
): LoanRefinance | undefined {
  const first = historical.find((r) => r.loanId === chain[0]);
  if (first?.fullTermStandardRemainingMonths == null) return undefined;
  const totalMonthsSaved = Math.max(
    0,
    first.fullTermStandardRemainingMonths - active.remainingMonths,
  );
  const monthsSavedByRefi = Math.max(
    0,
    totalMonthsSaved - active.monthsAheadOfSchedule,
  );
  return { chain, monthsSavedByRefi, totalMonthsSaved };
}
