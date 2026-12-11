/** Loan dates: month steps on a schedule, the rules for when a loan ended (an inactive one's
 *  end, an active one's payoff, whether it is still owed), and the note for a loan with no end. */
import type {
  AmortizationEntry,
  MortgageLoanInput,
  MortgageLoanResult,
} from "./mortgage.types";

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

/** When a loan ended, as of `asOfDate`: an inactive one at `loanEndDate`, an active one on its
 *  Paid Off Date once reached (the date the projection ends its payment). Else undefined. */
export function loanEndedOn(
  loan: MortgageLoanInput,
  loans: readonly MortgageLoanInput[],
  asOfDate: Date,
): Date | undefined {
  if (!loan.isActive) return loanEndDate(loan, loans);
  const end = loan.paidOffDate;
  return end && asOfDate >= end ? end : undefined;
}

/** A schedule's rows paid before a loan's end: a payment due that day is part of the payoff. */
export function rowsBefore(
  schedule: AmortizationEntry[],
  end: Date | undefined,
): AmortizationEntry[] {
  return end ? schedule.filter((e) => e.date < end) : schedule;
}

/** An active loan that ended on `end`, its schedule cut there: it owes nothing, and
 *  `endedBalance`, the balance after its last row, is what the payoff paid. */
export function payoff(
  loan: MortgageLoanInput,
  result: MortgageLoanResult,
  end: Date,
): MortgageLoanResult {
  return {
    ...result,
    paidOffDate: end,
    endedBalance:
      result.amortizationSchedule.at(-1)?.balance ?? loan.originalBalance,
    currentBalance: 0,
    payoffPercent: 1,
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
