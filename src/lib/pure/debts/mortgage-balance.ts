/**
 * Mortgage balance computation helpers.
 */
import { calculateMortgage } from "@/lib/pure/debts/mortgage";
import { leftOutLoanNotes } from "@/lib/pure/debts/loan-dates";
import type {
  MortgageLoanInput,
  MortgageLoanResult,
  MortgageExtraPayment,
  MortgageResult,
} from "@/lib/pure/debts/mortgage.types";
import { MAX_EXTRA_PAYMENTS } from "@/lib/constants";
import { toNumber } from "@/lib/utils/numbers";
import { sumBy } from "@/lib/utils/math";

/** The mortgage_loans columns these helpers read; a schema row fits. */
type MortgageLoanRow = {
  id: number;
  name: string;
  isActive: boolean;
  refinancedFromId: number | null;
  paidOffDate: string | null;
  principalAndInterest: string;
  interestRate: string;
  termYears: number;
  originalLoanAmount: string;
  firstPaymentDate: string;
  apiBalance: string | null;
  apiBalanceDate: string | null;
};

/** The mortgage_extra_payments columns these helpers read; a schema row fits. */
type MortgageExtraPaymentRow = {
  loanId: number;
  paymentDate: string | null;
  startDate: string | null;
  endDate: string | null;
  amount: string;
};

/**
 * The active mortgage loan — the only place that should resolve `isActive`
 * from an already-loaded loans array. Falls back to the first loan (by id)
 * if none is marked active. Returns undefined only when no loans exist.
 */
export function getActiveMortgageLoan<T extends { isActive: boolean }>(
  mortgageLoans: T[],
): T | undefined {
  return mortgageLoans.find((l) => l.isActive) ?? mortgageLoans[0];
}

/** `start` plus `months` calendar months (UTC, matching how the ISO date
 *  strings parse), clamped to the target month's last day. */
export function addMonthsClamped(start: Date, months: number): Date {
  const total = start.getUTCMonth() + months;
  const year = start.getUTCFullYear() + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const out = new Date(start);
  out.setUTCFullYear(year, month, Math.min(start.getUTCDate(), lastDay));
  return out;
}

/**
 * Build mortgage inputs from DB rows and compute current balance via amortization.
 * Used by networth and historical routers.
 */
export function buildMortgageInputs(
  mortgageLoans: MortgageLoanRow[],
  extraPayments: MortgageExtraPaymentRow[],
): { loanInputs: MortgageLoanInput[]; extras: MortgageExtraPayment[] } {
  const loanInputs: MortgageLoanInput[] = mortgageLoans.map((l) => ({
    id: l.id,
    name: l.name,
    originalBalance: toNumber(l.originalLoanAmount),
    interestRate: toNumber(l.interestRate),
    termMonths: l.termYears * 12,
    startDate: new Date(l.firstPaymentDate),
    monthlyPI: toNumber(l.principalAndInterest),
    refinancedFromId: l.refinancedFromId ?? undefined,
    isActive: l.isActive,
    paidOffDate: l.paidOffDate ? new Date(l.paidOffDate) : undefined,
    apiBalance: l.apiBalance ? toNumber(l.apiBalance) : undefined,
    apiBalanceDate: l.apiBalanceDate ? new Date(l.apiBalanceDate) : undefined,
  }));

  const extras: MortgageExtraPayment[] = [];
  for (const ep of extraPayments) {
    if (ep.paymentDate) {
      extras.push({
        loanId: ep.loanId,
        date: new Date(ep.paymentDate),
        amount: toNumber(ep.amount),
      });
    } else if (ep.startDate && ep.endDate) {
      const start = new Date(ep.startDate);
      const end = new Date(ep.endDate);
      // MAX_EXTRA_PAYMENTS imported from constants (50 years of monthly payments)
      let count = 0;
      // Each date is start + n months, clamped to that month's last day —
      // stepping with setMonth(+1) turns Jan 31 into Mar 3, then the 3rd of
      // every later month, dropping payments from the series.
      let current = addMonthsClamped(start, 0);
      while (current <= end && count < MAX_EXTRA_PAYMENTS) {
        extras.push({
          loanId: ep.loanId,
          date: current,
          amount: toNumber(ep.amount),
        });
        count++;
        current = addMonthsClamped(start, count);
      }
    }
  }

  return { loanInputs, extras };
}

/** The notes naming each loan `computeMortgageBalance` leaves out at every date. */
export function leftOutMortgageNotes(
  mortgageLoans: MortgageLoanRow[],
): string[] {
  return leftOutLoanNotes(buildMortgageInputs(mortgageLoans, []).loanInputs);
}

/** Total mortgage balance owed at `asOfDate`, across every loan owed then. A live balance
 *  (api_balance) applies only to the current period from its own date on;
 *  `currentDate` is the request's date (asOfDate's, unless asked another). */
export function computeMortgageBalance(
  mortgageLoans: MortgageLoanRow[],
  extraPayments: MortgageExtraPaymentRow[],
  asOfDate: Date,
  currentDate: Date = asOfDate,
): number {
  const { loanInputs, extras } = buildMortgageInputs(
    mortgageLoans,
    extraPayments,
  );
  const result = calculateMortgage({
    loans: loanInputs,
    extraPayments: extras,
    whatIfScenarios: [],
    asOfDate,
    currentDate,
  });
  return owedMortgageBalance(result, asOfDate);
}

/** The balance owed at `asOfDate` from a mortgage result: every loan owed then, from
 *  `owedFrom` until it was paid off or refinanced. An inactive loan with neither end is
 *  left out, and `leftOutMortgageNotes` names it. */
export function owedMortgageBalance(
  result: MortgageResult,
  asOfDate: Date,
): number {
  const owed = (l: MortgageLoanResult, end: Date | undefined) =>
    l.owedFrom <= asOfDate && (end === undefined || asOfDate < end);
  return (
    sumBy(
      result.loans.filter((l) => owed(l, l.paidOffDate)),
      (l) => l.currentBalance,
    ) +
    sumBy(
      result.historicalLoans.filter(
        (l) => l.paidOffDate !== undefined && owed(l, l.paidOffDate),
      ),
      (l) => l.currentBalance,
    )
  );
}
