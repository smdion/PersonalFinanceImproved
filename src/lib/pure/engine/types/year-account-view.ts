/** What a projection states about its account parts, each year and once a run. */
import type { IndividualAccountYearBalance } from "../../accounts/account-balances.types";

/** A year's money in one slice (parent, account type, tax type): the sum of
 *  its parts' year records, over the parts the year lists and the synthetic
 *  ones. */
export type SliceTotal = Pick<
  IndividualAccountYearBalance,
  | "parentCategory"
  | "category"
  | "taxType"
  | "balance"
  | "costBasis"
  | "contribution"
  | "employerMatch"
  | "growth"
  | "intentionalContribution"
  | "overflowContribution"
  | "rampContribution"
> & {
  /** The year's draw from the slice's parts. */
  withdrawal: number;
};

/** A year's account parts: the rows a page lists, and the money by slice. */
export type YearAccountView = {
  /** One row per listed part: every held part, and any other once it holds
   *  money. Empty on a run with no entered account. */
  individualAccountBalances: IndividualAccountYearBalance[];
  /** The year's money by slice, in the order the parts first name each one. */
  sliceTotals: SliceTotal[];
};

/** What a run states about its account parts. */
export type RunAccountFacts = {
  /** Some part is an entered account (a performance account, a snapshot row
   *  or a contribution account). Simple tax mode runs on synthetic parts. */
  holdsRealAccount: boolean;
};
