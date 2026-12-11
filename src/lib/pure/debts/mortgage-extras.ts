/** A mortgage's notes on its input: a loan's rate and P&I, and its extra payments. */
import type {
  MortgageExtraPayment,
  MortgageLoanInput,
  MortgageLoanResult,
} from "./mortgage.types";
import { formatPercent } from "../../utils/percent";
import { roundToCents } from "../../utils/math";
import { MONTHS_PER_YEAR } from "../../constants";

/** A month's interest on a balance, to the cent: the schedule's, and the P&I note's. */
export function monthlyInterest(balance: number, annualRate: number): number {
  return roundToCents(balance * (annualRate / MONTHS_PER_YEAR));
}

/** Notes on what the schedule can't read as entered: a rate that looks monthly, a P&I that
 *  never pays the loan off (no more than its first month's interest), a negative extra. */
export function inputWarnings(
  loans: readonly MortgageLoanInput[],
  extraPayments: readonly MortgageExtraPayment[],
): string[] {
  const warnings: string[] = [];
  for (const loan of loans) {
    if (loan.interestRate > 0 && loan.interestRate < 0.01) {
      warnings.push(
        `${loan.name}: interest rate ${formatPercent(loan.interestRate, 3)} looks like a monthly rate. ` +
          `This calculator expects an annual rate (e.g. 0.065 for 6.5%).`,
      );
    }
    const { originalBalance, interestRate, monthlyPI } = loan;
    const firstInterest = monthlyInterest(originalBalance, interestRate);
    if (originalBalance > 0 && monthlyPI <= firstInterest) {
      warnings.push(
        `${loan.name}: its P&I of $${monthlyPI.toFixed(2)} is no more than its first month's interest, so this payment never pays off the loan.`,
      );
    }
  }
  for (const ep of extraPayments) {
    if (ep.amount < 0) {
      warnings.push(
        `Extra payment on ${ep.date} has negative amount ($${ep.amount.toFixed(2)}). ` +
          `Negative extra payments are not supported and will be ignored.`,
      );
    }
  }
  return warnings;
}

export function isSameMonth(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth()
  );
}

/** A note naming a loan's extra payments that fall in a month with no payment (before its
 *  first payment, or after it ended or was paid off): its schedule leaves them out. */
export function droppedExtrasWarnings(
  extraPayments: MortgageExtraPayment[],
  results: Pick<
    MortgageLoanResult,
    "loanId" | "name" | "amortizationSchedule"
  >[],
): string[] {
  return results.flatMap(({ loanId, name, amortizationSchedule }) => {
    const dropped = extraPayments.filter(
      (ep) =>
        ep.loanId === loanId &&
        ep.amount > 0 &&
        !amortizationSchedule.some((e) => isSameMonth(e.date, ep.date)),
    );
    if (dropped.length === 0) return [];
    const one = dropped.length === 1;
    const count = `${dropped.length} extra payment${one ? "" : "s"}`;
    return [
      `${name}: ${count} ${one ? "falls" : "fall"} in months with no payment on this loan (before its first payment, or after it ended or was paid off), so ${one ? "it is" : "they are"} not counted.`,
    ];
  });
}
