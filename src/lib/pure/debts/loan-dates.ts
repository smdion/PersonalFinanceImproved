/** Loan dates: month steps on a schedule, the rules for when a loan ended (an inactive one's
 *  end, an active one's payoff, whether it is still owed), and the note for a loan with no end. */
import type { MortgageLoanInput, MortgageLoanResult } from "./mortgage.types";

/**
 * Adds N months to a date, clamping the day to the last day of the target month.
 * Uses UTC methods and normalises to noon UTC so that timezone differences between
 * server (UTC) and client (e.g. CST/UTC-6) never shift the displayed month.
 */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  result.setUTCHours(12, 0, 0, 0); // noon UTC avoids day-boundary timezone shifts
  const targetMonth = result.getUTCMonth() + months;
  result.setUTCMonth(targetMonth);
  // If the day overflowed into the next month (e.g. Feb 31 → Mar 3),
  // roll back to the last day of the intended month.
  if (result.getUTCMonth() !== ((targetMonth % 12) + 12) % 12) {
    result.setUTCDate(0); // moves to the last day of the previous month
  }
  return result;
}

/** When an inactive loan ended: its payoff date, else a month before its refinancing loan's
 *  first payment (interest is paid in arrears). Undefined when neither is known: no date says
 *  when it stopped, so the loan is left out of every balance. */
export function loanEndDate(
  loan: MortgageLoanInput,
  loans: readonly MortgageLoanInput[],
): Date | undefined {
  const successor = loans.find((l) => l.refinancedFromId === loan.id);
  return (
    loan.paidOffDate ??
    (successor ? addMonths(successor.startDate, -1) : undefined)
  );
}

/** An active loan's balance at `asOfDate`: from its Paid Off Date on, the date the projection
 *  ends its payment, it owes nothing, and `endedBalance` is what the payoff paid. Its schedule
 *  and the figures read from it are left as they are. */
export function payoff(
  loan: MortgageLoanInput,
  result: MortgageLoanResult,
  asOfDate: Date,
): MortgageLoanResult {
  const end = loan.paidOffDate;
  if (!end || asOfDate < end) return result;
  const paid = result.amortizationSchedule.filter((e) => e.date < end);
  return {
    ...result,
    paidOffDate: end,
    endedBalance: paid.at(-1)?.balance ?? loan.originalBalance,
    currentBalance: 0,
    payoffPercent: 1,
    apiBalance: undefined,
    apiBalanceDate: undefined,
    calculatedBalance: undefined,
  };
}

/** Is an active loan's result still owed: payments left and no Paid Off Date reached
 *  (`payoff` sets `paidOffDate` only then). Not for an inactive loan's result. */
export function isLoanOwed(loan: {
  remainingMonths: number;
  paidOffDate?: Date | string;
}): boolean {
  return loan.remainingMonths > 0 && !loan.paidOffDate;
}

/** A note naming each inactive loan that `loanEndDate` gives no end, as its balance is left out. */
export function leftOutLoanNotes(
  loans: readonly MortgageLoanInput[],
): string[] {
  return loans
    .filter((l) => !l.isActive && loanEndDate(l, loans) === undefined)
    .map(
      (l) =>
        `${l.name} is inactive with no payoff date and no loan refinancing it, so its balance is left out. Add its payoff date.`,
    );
}
