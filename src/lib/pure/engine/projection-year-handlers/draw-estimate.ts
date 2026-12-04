/** A year's withdrawal sized against its own tax: one estimate for a retirement year and a gap year. */
import { estimateWithdrawalTaxCost } from "../withdrawal-solver";
import type { TaxEstimationInput } from "../withdrawal-trial";
import type { DrawYear, ProjectionContext, ProjectionLoopState } from "./types";

/** The solver's withdrawal for the need, on the year's grown tables, balances
 *  and parts, as the year's real draw routes and prices it. */
export function estimateYearDraw(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DrawYear,
  need: Pick<
    TaxEstimationInput,
    "afterTaxNeed" | "fixedGrossWithdrawal" | "pay" | "ssSurplus" | "rmdFloor"
  >,
) {
  const { input, indAccounts, indKey } = ctx;
  const { filingStatus } = input;
  const { balances, accountBalance, indBalance, indBasis } = state;
  const { year, config, eligibility, taxRates, ssIncome } = thisYear;
  const { retirementBasisRatio } = thisYear;
  const { totalBalance, nonRetirement } = thisYear.setup;
  const { grownTaxBrackets } = thisYear.tables;
  const { grownStandardDeduction, grownLtcgBrackets } = thisYear.tables;
  return estimateWithdrawalTaxCost({
    ...need,
    ssIncome,
    filingStatus,
    config,
    // The grown tables, as the real year sees them.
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
}
