/**
 * The plan's job years: each projection job's whole working years, and a retirement year that
 * earners leave partway through (UD-02): each one's last day at work in it and their work
 * months. Each contribution row's entry for a later year is cap-request.ts's withWorkMonths.
 */
import { MONTHS_PER_YEAR } from "@/lib/constants";
import { calendarMonth, calendarYear } from "@/lib/utils/date";
import type { JobRef } from "@/lib/pure/contributions/contribution-rows";
import type { JobForPaycheckInput } from "@/lib/pure/paycheck/paycheck-input";
import { type JobLike, workingYears } from "./profiles";

/** Year 0's months in the plan (UD-01): the months after the as-of day's, and its own month when
 *  the day is on or before the 15th (Jan 1 → 12, Jul 1 → 6, Mar 30 → 9). */
export const planMonthsLeft = (asOf: Date) =>
  MONTHS_PER_YEAR - asOf.getMonth() - (asOf.getDate() > 15 ? 1 : 0);

/** A job whose checks a split year counts: its pay calendar and dates. */
type ScheduledJob = JobRef &
  JobLike &
  Pick<JobForPaycheckInput, "anchorPayDate" | "payPeriod">;

/** A retirement year after the as-of year that earners leave partway through: its calendar year,
 *  each one's last day at work in it (YYYY-MM-DD) and the jobs whose checks their rows count. */
export type SplitYear = {
  year: number;
  lastDays: Record<number, string>;
  jobs: readonly ScheduledJob[];
};

/** A person's last day at work in `year`: the latest end of their jobs in it. None when one of
 *  them runs past the year: a job followed by another is a job change, not a retirement. */
function lastDayIn(
  jobs: readonly JobLike[],
  personId: number,
  year: number,
): string | undefined {
  const inYear = jobs.filter(
    (j) =>
      j.personId === personId &&
      !j.isSpeculative &&
      calendarYear(j.startDate) <= year &&
      (j.endDate === null || calendarYear(j.endDate) >= year),
  );
  const ends = inYear.flatMap((j) =>
    j.endDate && calendarYear(j.endDate) === year
      ? [j.endDate.slice(0, 10)]
      : [],
  );
  return ends.length === inYear.length ? ends.sort().at(-1) : undefined;
}

/** Each projection job's whole working years, and the split of the plan's retirement year for
 *  each person whose working years end in it, read from all the household's `jobs`, with their
 *  work months: whole months, a first job's from its start, year 0's from its first plan month. */
export function jobYears(
  activeJobs: readonly ScheduledJob[],
  jobs: readonly JobLike[],
  retirementYear: number,
  asOf: Date,
) {
  const working = Object.fromEntries(
    activeJobs.flatMap((j) => {
      const w = workingYears(j, asOf);
      return w ? [[j.personId, w] as const] : [];
    }),
  );
  const later = retirementYear > asOf.getFullYear();
  const planStart =
    retirementYear === asOf.getFullYear()
      ? MONTHS_PER_YEAR - planMonthsLeft(asOf)
      : 0;
  const split = activeJobs.flatMap((j) => {
    const w = working[j.personId];
    const day =
      retirementYear >= asOf.getFullYear() && w?.end === retirementYear
        ? lastDayIn(jobs, j.personId, retirementYear)
        : undefined;
    if (!day) return [];
    // A first job starting in the year is worked from its start month.
    const start =
      w?.start === retirementYear ? calendarMonth(j.startDate) - 1 : 0;
    const before = Math.max(start, planStart);
    const months = Math.max(0, calendarMonth(day) - before);
    return [{ id: j.personId, day, months }];
  });
  const byPerson = <T>(value: (s: (typeof split)[number]) => T) =>
    Object.fromEntries(split.map((s) => [s.id, value(s)]));
  // Year 0's rows keep their checks left (withLeftThisYear), counted through each job's end.
  const splitYear: SplitYear | undefined =
    later && split.length > 0
      ? {
          year: retirementYear,
          lastDays: byPerson((s) => s.day),
          jobs: activeJobs,
        }
      : undefined;
  return {
    workingYearsByPerson: Object.keys(working).length > 0 ? working : undefined,
    splitYear,
    workMonths: split.length > 0 ? byPerson((s) => s.months) : undefined,
  };
}
