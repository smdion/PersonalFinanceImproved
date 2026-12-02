/**
 * The plan's job years: each projection job's whole working years, and a later retirement year
 * that earners leave partway through (UD-02): each one's last day at work in it and their work
 * months. Each contribution row's entry for that year is cap-request.ts's withWorkMonths.
 */
import { calendarMonth, calendarYear } from "@/lib/utils/date";
import type { JobRef } from "@/lib/pure/contributions/contribution-rows";
import type { JobForPaycheckInput } from "@/lib/pure/paycheck/paycheck-input";
import { type JobLike, workingYears } from "./profiles";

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

/** Each earner's work months in the split year (the engine's `retirementYearWorkMonths`): whole
 *  months through their last day's month. */
const retirementYearWorkMonths = (split: SplitYear | undefined) =>
  split &&
  Object.fromEntries(
    Object.entries(split.lastDays).map(([id, day]) => [id, calendarMonth(day)]),
  );

/** Each projection job's whole working years, and the split of a retirement year after `asOf`'s
 *  calendar year (the engine's year 0) for each person whose working years end in it, read from
 *  all the household's `jobs`. Each is absent, not empty, with no entry. */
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
  const lastDays = Object.fromEntries(
    Object.entries(working).flatMap(([id, w]) => {
      const day =
        later && w.end === retirementYear
          ? lastDayIn(jobs, Number(id), retirementYear)
          : undefined;
      return day ? [[id, day] as const] : [];
    }),
  );
  const splitYear: SplitYear | undefined =
    Object.keys(lastDays).length > 0
      ? { year: retirementYear, lastDays, jobs: activeJobs }
      : undefined;
  return {
    workingYearsByPerson: Object.keys(working).length > 0 ? working : undefined,
    splitYear,
    workMonths: retirementYearWorkMonths(splitYear),
  };
}
