import { safeDivide } from "@/lib/utils/math";

/**
 * A strategy's summary figures for the comparison table. Each year is put in display dollars by
 * its own deflator before averaging or comparing (one year's deflator misstates far-out years).
 */
type StrategyYear = {
  year: number;
  /** The year's withdrawal and spending as rates a year (a part year's, UD-01; yearly-rate.ts). */
  yearlyWithdrawal: number;
  yearlySpending: number;
  retirementBalance: number;
};

export function strategySummary(
  years: readonly StrategyYear[],
  toDisplay: (value: number, year: number) => number,
) {
  const spending = years.map((y) => toDisplay(y.yearlySpending, y.year));
  const withdrawals = years.map((y) => toDisplay(y.yearlyWithdrawal, y.year));
  const average = (xs: number[]) =>
    safeDivide(
      xs.reduce((t, x) => t + x, 0),
      xs.length,
      0,
    );
  const last = years.at(-1);
  return {
    year1Spending: spending[0] ?? 0,
    avgSpending: average(spending),
    year1Withdrawal: withdrawals[0] ?? 0,
    avgWithdrawal: average(withdrawals),
    minWithdrawal: withdrawals.length > 0 ? Math.min(...withdrawals) : 0,
    maxWithdrawal: withdrawals.length > 0 ? Math.max(...withdrawals) : 0,
    legacy: last ? toDisplay(last.retirementBalance, last.year) : 0,
  };
}
