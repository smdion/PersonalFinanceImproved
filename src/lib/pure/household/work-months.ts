/**
 * The plan's job years: each projection job's whole working years, and a retirement year that
 * earners leave partway through (UD-02): each one's last day at work in it and their work
 * months. Each contribution row's entry for a later year is cap-request.ts's withWorkMonths.
 */
import { MONTHS_PER_YEAR } from "@/lib/constants";
import { roundToCents, sumBy } from "@/lib/utils/math";
import { calendarMonth, calendarYear } from "@/lib/utils/date";
import type { JobRef } from "@/lib/pure/contributions/contribution-rows";
import type { JobForPaycheckInput } from "@/lib/pure/paycheck/paycheck-input";
import {
  type EndedJobCalendar,
  type EndedJobTerms,
} from "@/lib/pure/paycheck/ended-job-pay";
import { type JobLike, workingYears } from "./profiles";
import { planMonthsLeft } from "./household-timeline";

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

/** A person's jobs held in `year`, speculative ones left out. */
const jobsIn = (jobs: readonly JobLike[], personId: number, year: number) =>
  jobs.filter(
    (j) =>
      j.personId === personId &&
      !j.isSpeculative &&
      calendarYear(j.startDate) <= year &&
      (j.endDate === null || calendarYear(j.endDate) >= year),
  );

/** The months of `year` before a person's first day at work in it (`inYear`, their jobs in
 *  it): 0 when one of them started before the year. */
const monthsBeforeWork = (inYear: readonly JobLike[], year: number) =>
  Math.min(
    ...inYear.map((j) =>
      calendarYear(j.startDate) < year ? 0 : calendarMonth(j.startDate) - 1,
    ),
  );

/** A person's last day at work in `year`, from their jobs in it: the latest end. None when one of
 *  them runs past the year: a job followed by another is a job change, not a retirement. */
function lastDayIn(
  inYear: readonly JobLike[],
  year: number,
): string | undefined {
  const ends = inYear.flatMap((j) =>
    j.endDate && calendarYear(j.endDate) === year
      ? [j.endDate.slice(0, 10)]
      : [],
  );
  return ends.length === inYear.length ? ends.sort().at(-1) : undefined;
}

/** An ended job's Salary Profile entry: its pay (`endedJobPay`'s terms) and its pay calendar. */
export type EndedJobComp = EndedJobTerms & {
  calendar: EndedJobCalendar;
};

/** An ended job's year-0 wages, whether its bonus has no month, and `grossOnly`: its pay before
 *  its pre-tax money, as Paycheck couldn't price it. */
export type EndedJobWages = {
  wages: number;
  bonusUndated: boolean;
  grossOnly: boolean;
};

/** Year 0's pay of each person with no projection job, from their jobs ended in it before the
 *  as-of day (`payOf`). Named: a job with no Salary Profile entry (`unpaid`, adds none), one
 *  whose bonus has no month (`undatedBonus`) and one priced before pre-tax money (`grossOnly`). */
function wagesBeforeAsOf<J extends JobLike & { id: number }>(
  activeJobs: readonly JobLike[],
  jobs: readonly J[],
  asOf: Date,
  payOf: (job: J & { endDate: string }) => EndedJobWages | undefined,
) {
  const year = asOf.getFullYear();
  const followed = new Set(activeJobs.map((j) => j.personId));
  const ended = jobs.flatMap((j) =>
    !followed.has(j.personId) &&
    !j.isSpeculative &&
    j.endDate &&
    calendarYear(j.endDate) === year
      ? [{ ...j, endDate: j.endDate }]
      : [],
  );
  const paid = ended.map((j) => ({ ...j, pay: payOf(j) }));
  const priced = paid.flatMap(({ pay, ...j }) => (pay ? [{ ...j, pay }] : []));
  const pay = [...new Set(priced.map((j) => j.personId))].flatMap((id) => {
    const sum = sumBy(
      priced.filter((j) => j.personId === id),
      (j) => j.pay.wages,
    );
    return sum > 0 ? [[id, roundToCents(sum)] as const] : [];
  });
  return {
    pay,
    unpaid: paid.filter((j) => j.pay === undefined),
    undatedBonus: priced.filter((j) => j.pay.bonusUndated),
    grossOnly: priced.filter((j) => j.pay.grossOnly),
  };
}

/** Each projection job's working years, the retirement year split for each person whose working
 *  years end in it (a first job's from its start, year 0's from its plan months), year 0's months
 *  before work and wages before the plan (`splitMonths`), and ended jobs to name in notes. */
export function jobYears<J extends JobLike & { id: number }>(
  activeJobs: readonly ScheduledJob[],
  jobs: readonly J[],
  retirementYear: number,
  asOf: Date,
  endedPayOf: (job: J & { endDate: string }) => EndedJobWages | undefined,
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
    const inYear = jobsIn(jobs, j.personId, retirementYear);
    const day =
      retirementYear >= asOf.getFullYear() && w?.end === retirementYear
        ? lastDayIn(inYear, retirementYear)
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
  const started = activeJobs.flatMap((j) => {
    const inYear = jobsIn(jobs, j.personId, asOf.getFullYear());
    const idle =
      inYear.length > 0 ? monthsBeforeWork(inYear, asOf.getFullYear()) : 0;
    return idle > 0 ? [[j.personId, idle] as const] : [];
  });
  const {
    pay: before,
    unpaid,
    undatedBonus,
    grossOnly,
  } = wagesBeforeAsOf(activeJobs, jobs, asOf, endedPayOf);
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
    splitMonths: {
      ...(split.length > 0 && {
        retirementYearWorkMonths: byPerson((s) => s.months),
      }),
      ...(started.length > 0 && {
        firstYearJobStarts: Object.fromEntries(started),
      }),
      ...(before.length > 0 && {
        firstYearWagesBefore: Object.fromEntries(before),
      }),
    },
    unpricedJobs: unpaid,
    undatedBonusJobs: undatedBonus,
    grossOnlyJobs: grossOnly,
  };
}
