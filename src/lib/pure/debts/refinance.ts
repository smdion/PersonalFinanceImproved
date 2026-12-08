/** The refinance card's comparison: the loan as it runs against a new loan on its balance. */
import {
  calculateLoanMonthlyPayment,
  roundToCents,
  safeDivide,
} from "../../utils/math";

export type RefinanceComparison = {
  newMonthly: number;
  newTotalInterest: number;
  /** The loan's P&I less the new payment; below 0 when the new one costs more. */
  monthlySavings: number;
  /** Interest left on the loan, less the new loan's interest and the closing costs. */
  netSavings: number;
  /** Whole months until the monthly savings repay the closing costs; 0 when there are none. */
  breakEvenMonths: number;
};

/** A new loan of `balance` at `annualRate` over `termYears`, against the loan's own P&I
 *  and the interest it has left. Closing costs are paid in cash. */
export function compareRefinance(input: {
  balance: number;
  monthlyPI: number;
  remainingInterest: number;
  annualRate: number;
  termYears: number;
  closingCosts: number;
}): RefinanceComparison {
  const { balance, closingCosts } = input;
  const newMonthly = calculateLoanMonthlyPayment(
    balance,
    input.annualRate,
    input.termYears,
  );
  // At 0% the product can land a hair under the balance: no interest, never below $0.
  const newTotalInterest = Math.max(
    0,
    roundToCents(newMonthly * input.termYears * 12 - balance),
  );
  const monthlySavings = input.monthlyPI - newMonthly;
  const breakEvenMonths =
    closingCosts > 0 && monthlySavings > 0
      ? Math.ceil(safeDivide(closingCosts, monthlySavings))
      : 0;
  return {
    newMonthly,
    newTotalInterest,
    monthlySavings,
    netSavings: input.remainingInterest - newTotalInterest - closingCosts,
    breakEvenMonths,
  };
}
