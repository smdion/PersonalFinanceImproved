/**
 * Where the plan expected the money to be today: the last finalized year's ending balance grown
 * at the plan's return for the year so far, plus that part's planned contributions (half-grown on
 * average; those credited at its start in full). A projection, from today's balances, can't.
 */
import { MS_PER_DAY } from "@/lib/constants";

/** Share of `year` gone by at the end of `day` (YYYY-MM-DD). */
export function yearFraction(day: string, year: number): number {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const at = Date.parse(`${day}T00:00:00Z`) + MS_PER_DAY;
  return Math.min(1, Math.max(0, (at - start) / (end - start)));
}

export function planExpectedNow(args: {
  yearStartBalance: number;
  /** The plan's annual return this year. */
  annualRate: number;
  /** The plan's contributions for the whole year that come in through it, employer included. */
  yearContributions: number;
  /** Contributions the plan credits at the year's start (a split year's work months'). */
  creditedAtStart: number;
  /** Share of the year gone by. */
  fraction: number;
}): number {
  const { yearStartBalance, annualRate, yearContributions, fraction } = args;
  const growth = (share: number) => Math.pow(1 + annualRate, share);
  return (
    (yearStartBalance + args.creditedAtStart) * growth(fraction) +
    yearContributions * fraction * growth(fraction / 2)
  );
}
