/** The decumulation year's after-tax need, and the withdrawal that meets it. */
import { roundToCents } from "../../../utils/math";
import { estimateWithdrawalTaxCost } from "../withdrawal-solver";
import { yearWorkPay } from "./work-pay";
import type { YearStart } from "./year-start";
import { irmaaInNeed } from "./irmaa-charge";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** Spending less Social Security (plus IRMAA paid on top of the budget),
 *  then the gross withdrawal the solver sizes to cover it and its tax; a
 *  withdrawal-sized year's need is what that withdrawal delivers. */
export function yearNeed(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  { irmaa, saving }: YearStart,
) {
  const { input, indAccounts, indKey } = ctx;
  const { filingStatus } = input;
  const { balances, accountBalance, indBalance, indBasis } = state;
  const { year, config, eligibility, taxRates, ssIncome } = thisYear;
  const { retirementBasisRatio } = thisYear;
  const { totalBalance, nonRetirement } = thisYear.setup;
  const { grownTaxBrackets } = thisYear.tables;
  const { grownStandardDeduction, grownLtcgBrackets } = thisYear.tables;
  // IRMAA on top of the budget joins a need-sized year's need (never
  // projectedExpenses or taxCost) when the year starts knowing it.
  const inNeed = irmaaInNeed(irmaa, state);
  // The year's share of spending, or of a strategy-sized withdrawal (UD-01).
  const { spendingShare: share } = thisYear.setup;
  const expenses = state.projectedExpenses * share;
  const sized = state.portfolioWithdrawal;
  // The after-tax need: spending (and that IRMAA) less Social Security, or what a withdrawal
  // the strategy sized (Social Security on top) delivers after tax (from the estimate below).
  let afterTaxNeed = roundToCents(Math.max(0, expenses + inNeed - ssIncome));
  // Social Security beyond spending pays the year's tax first, as the solver credits it; a
  // withdrawal-sized year has Social Security on top by definition.
  const ssSurplus =
    sized === null ? Math.max(0, ssIncome - expenses - inNeed) : 0;
  const pay = yearWorkPay(ctx, state, thisYear, saving);
  const taxEstimate = estimateWithdrawalTaxCost({
    afterTaxNeed,
    fixedGrossWithdrawal: sized === null ? undefined : sized * share,
    ssIncome,
    pay,
    ssSurplus,
    filingStatus,
    config,
    // The grown brackets and deduction: the estimate and the year's real
    // routing and tax must see the same values.
    taxRates: {
      ...taxRates,
      taxBrackets: grownTaxBrackets,
      standardDeduction: grownStandardDeduction,
      ltcgBrackets: grownLtcgBrackets,
    },
    balances,
    accountBalance,
    totalBalance,
    brokerageBasisRatio: retirementBasisRatio,
    eligibility,
    nonRetirement,
    indAccounts,
    indKey,
    indBalance,
    indBasis,
    year,
  });
  const { targetWithdrawal } = taxEstimate;
  if (taxEstimate.derivedAfterTaxNeed !== undefined)
    afterTaxNeed = taxEstimate.derivedAfterTaxNeed;

  return { afterTaxNeed, ssSurplus, taxEstimate, targetWithdrawal, irmaa, pay };
}
