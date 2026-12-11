/** What a projection states each year and once a run: its account parts, and each year's price level. */
import type { IndividualAccountYearBalance } from "../../accounts/account-balances.types";
import type { OneTimeExpenseDraw, UnresolvedLumpSum } from "./year-overrides";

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

/** Where a year's spending comes from: a figure typed for it, one typed for an
 *  earlier year of its phase, the Initial Withdrawal Rate of a Rate-Seeded
 *  retirement (never a working year), or the budget. */
export type SpendingSource = "typed" | "carried" | "rate" | "budget";

/** A year's spending source; a carried figure also names the year it was typed for. */
export type SpendingSourceFacts =
  | { spendingSource: "carried"; carriedFromYear: number }
  | {
      spendingSource: Exclude<SpendingSource, "carried">;
      carriedFromYear?: never;
    };

/** What every year row carries: its account parts, the run's price level in
 *  its year (1 in the as-of year) for today's dollars, and its spending's source. */
export type YearRowBase = YearAccountView &
  SpendingSourceFacts & {
    priceLevel: number;
    /** The year's one-time expenses and their part of its draw; absent when it charges none. */
    oneTimeExpense?: OneTimeExpenseDraw;
  };

/** What a run states about its account parts. */
export type RunAccountFacts = {
  /** Some part is an entered account (a performance account, a snapshot row
   *  or a contribution account). Simple tax mode runs on synthetic parts. */
  holdsRealAccount: boolean;
  /** The lump sums that pick no single part, each year's (none without an
   *  entered account). */
  unresolvedLumpSums: UnresolvedLumpSum[];
};
