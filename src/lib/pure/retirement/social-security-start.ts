/**
 * The month a Social Security benefit starts, and the share of a year it is owed. A year counts
 * the months owed, not the months paid: SSA pays each month's benefit the month after.
 */
import { MONTHS_PER_YEAR } from "@/lib/constants";
import { SS_EARLIEST_CLAIMING_AGE_MONTHS } from "@/lib/config/social-security";

/** A calendar month: its year and its month, 1–12. */
export type CalendarMonth = { year: number; month: number };

/**
 * The first month a benefit claimed at a whole-year `claimAge` is owed: the birth month of the
 * year that age is reached (20 CFR 404.311). At 62 it needs the age all month, so the month
 * after (POMS RS 00615.010). Only the birth month is known, so a 1st or 2nd birthday isn't sooner.
 */
export function socialSecurityStartMonth(
  birthYear: number,
  birthMonth: number,
  claimAge: number,
): CalendarMonth {
  const ageAllMonth =
    claimAge * MONTHS_PER_YEAR <= SS_EARLIEST_CLAIMING_AGE_MONTHS;
  const months =
    (birthYear + claimAge) * MONTHS_PER_YEAR +
    birthMonth -
    1 +
    (ageAllMonth ? 1 : 0);
  return {
    year: Math.floor(months / MONTHS_PER_YEAR),
    month: (months % MONTHS_PER_YEAR) + 1,
  };
}

/** The share of `year` a benefit owed from `start` is owed: none before its year, its months
 *  left in that year (`13 − month` of 12), all of every later year. */
export function shareOfYearOwed(start: CalendarMonth, year: number): number {
  if (year < start.year) return 0;
  if (year > start.year) return 1;
  return (MONTHS_PER_YEAR + 1 - start.month) / MONTHS_PER_YEAR;
}
