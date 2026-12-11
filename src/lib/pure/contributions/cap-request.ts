/** The IRS-limit cap pass for a request: the household's jobs and this year's pay. */
import {
  type CappedRowFields,
  type CapPassRow,
  type CapRequestHousehold,
  capEffectiveContribs,
  capPassWithYearMoney,
} from "./cap-pass";
import type { JobRef } from "./contribution-rows";
import type { CapJobPay, CapPassPerson } from "./this-year-amounts";
import { WHOLE_YEAR } from "./already-in";
import {
  categoriesWithIrsLimit,
  getAccountTypeConfig,
} from "@/lib/config/account-types";
import { calendarDateOf } from "@/lib/utils/calendar-date";
import { safeDivide } from "@/lib/utils/math";
import {
  type JobLike,
  filterActiveJobs,
  whatIfForJob,
} from "@/lib/pure/household/profiles";
import {
  type SalaryProfileActiveMap,
  type SalaryActiveMap,
  thisYearJobPay,
} from "@/lib/pure/household/compensation";
import {
  type JobForPaycheckInput,
  jobScheduleDates,
} from "@/lib/pure/paycheck/paycheck-input";
import {
  jobCheckShare,
  jobChecksLeft,
} from "@/lib/pure/paycheck/job-last-check";
import { bonusCheckNumber } from "@/lib/pure/paycheck/bonus-check";
import { payCalendarDay } from "@/lib/utils/date";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import { rowPaySchedule } from "./row-pay";
import { fractionFromPercent } from "./contribution-amount";
import { toNumber } from "@/lib/utils/numbers";
import type { SplitYear } from "@/lib/pure/household/work-months";

/** A job as the request's cap pass reads it: its dates, pay schedule and bonus date. */
export type CapJob = JobRef &
  JobLike &
  Pick<
    JobForPaycheckInput,
    "payPeriod" | "anchorPayDate" | "bonusMonth" | "bonusDayOfMonth"
  >;

/** A job's pay over a year: salary, its bonus and the two together. */
export type JobYearPay = CapJobPay & { bonusGross: number; totalComp: number };

const dayOf = (date: string | Date) =>
  typeof date === "string" ? date.slice(0, 10) : calendarDateOf(date);

/**
 * The months a person's HSA rows cover in the tax year (IRC 223(b)(2)), as a mask: every month
 * when one has no job or its job is held on Dec 1 (the last-month rule, 223(b)(8)), else the
 * months whose 1st falls inside an HSA row's job.
 */
function coveredMonths(
  rows: readonly CapPassRow[],
  jobs: readonly CapJob[],
  personId: number,
  taxYear: number,
): number {
  let mask = 0;
  let hasHsa = false;
  for (const r of rows) {
    const type = categoriesWithIrsLimit().find((c) => c === r.accountType);
    if (r.personId !== personId || !type) continue;
    if (!getAccountTypeConfig(type).irsLimitKeys?.coverageVariant) continue;
    hasHsa = true;
    const job = jobs.find((j) => j.id === r.jobId);
    if (r.jobId === null) return WHOLE_YEAR;
    if (!job) continue;
    for (let m = 0; m < 12; m++) {
      const first = `${taxYear}-${String(m + 1).padStart(2, "0")}-01`;
      if (
        dayOf(job.startDate) <= first &&
        (!job.endDate || dayOf(job.endDate) >= first)
      )
        mask |= 1 << m;
    }
  }
  return !hasHsa || mask & (1 << 11) ? WHOLE_YEAR : mask;
}

/** The pass's this-year input (415(c), 219: this year's pay, Reg. 1.415(c)-2(e)): every job held in
 *  the tax year, current ones first, with the share of a year's checks it pays, its bonus only on
 *  one of its checks and whether it ended before `asOf`; and each person's HSA months. */
function thisYearInput(
  rows: readonly CapPassRow[],
  household: CapRequestHousehold,
  jobs: readonly CapJob[],
  asOf: Date,
  activeJobs: readonly CapJob[],
  payOf: (job: CapJob) => JobYearPay,
) {
  const { taxYear } = household;
  const held = jobs.filter(
    (j) =>
      !j.isSpeculative &&
      household.people.some((p) => p.id === j.personId) &&
      dayOf(j.startDate) <= `${taxYear}-12-31` &&
      (!j.endDate || dayOf(j.endDate) >= `${taxYear}-01-01`),
  );
  const ordered = [
    ...activeJobs,
    ...held.filter((j) => !activeJobs.includes(j)),
  ];
  const jobSalaries = ordered.map((job): JobYearPay => {
    const pay = payOf(job);
    if (!job.payPeriod) return pay;
    const input = {
      asOfDate: asOf,
      payPeriod: job.payPeriod,
      bonusMonth: job.bonusMonth ?? null,
      bonusDayOfMonth: job.bonusDayOfMonth ?? null,
      ...jobScheduleDates(job),
    };
    const { share } = jobCheckShare(job, job.payPeriod, asOf);
    const check = bonusCheckNumber(input, pay.bonusGross);
    const bonusGross = check !== null ? pay.bonusGross : 0;
    return {
      ...pay,
      bonusGross,
      share,
      totalComp:
        pay.totalComp -
        pay.salary * (1 - share) -
        (pay.bonusGross - bonusGross),
      ...(job.endDate && dayOf(job.endDate) < dayOf(asOf)
        ? { ended: true as const }
        : {}),
    };
  });
  const people = household.people.map((p): CapPassPerson => {
    const months = coveredMonths(rows, ordered, p.id, taxYear);
    return months === WHOLE_YEAR ? p : { ...p, coveredMonths: months };
  });
  return { activeJobs: ordered, jobSalaries, people };
}

/** The request's jobs held on its date in its tax year (else on Dec 31) and each job's pay. */
function requestJobs(
  household: CapRequestHousehold,
  jobs: readonly CapJob[],
  salaryProfileActiveMap: SalaryProfileActiveMap,
  salaryActiveMap: SalaryActiveMap,
) {
  const asOf =
    household.taxYear === household.asOf.getFullYear()
      ? household.asOf
      : new Date(household.taxYear, 11, 31);
  const activeJobs = filterActiveJobs(jobs, asOf).filter((j) =>
    household.people.some((p) => p.id === j.personId),
  );
  const payOf = (job: CapJob): JobYearPay => {
    const whatIf = whatIfForJob(job, jobs, asOf, salaryActiveMap);
    const pay = thisYearJobPay(
      job,
      salaryProfileActiveMap,
      whatIf,
      household.taxYear,
    );
    const { salary, bonusGross, totalComp } = pay;
    return { job, salary, bonusGross, totalComp };
  };
  return { asOf, activeJobs, payOf };
}

/** Cap a request's effective rows on a year's pay at the jobs held on its date (the rate a year of
 *  checks pays): every job each person holds counts (IRC 219(f)(1)); a What-If salary is the current job's only. */
export function capAtYearRate<R extends CapPassRow>(
  rows: readonly R[],
  household: CapRequestHousehold,
  jobs: readonly CapJob[],
  salaryProfileActiveMap: SalaryProfileActiveMap,
  salaryActiveMap: SalaryActiveMap,
): (R & CappedRowFields)[] {
  const { activeJobs, payOf } = requestJobs(
    household,
    jobs,
    salaryProfileActiveMap,
    salaryActiveMap,
  );
  return capEffectiveContribs(rows, {
    ...household,
    activeJobs,
    jobSalaries: activeJobs.map(payOf),
  });
}

/** Cap a request's effective rows on this tax year's checks at every job held in it (thisYearInput):
 *  what every figure of the request reads. */
export function capForRequest<R extends CapPassRow>(
  ...request: Parameters<typeof capAtYearRate<R>>
): (R & CappedRowFields)[] {
  return capForRequestWithYearMoney(...request).rows;
}

/** capForRequest, with each row's money this tax year after the cut (rowYearMoney, when asked)
 *  and each job's pay on its checks this year (`share`; `totalComp` less a bonus it doesn't pay). */
export function capForRequestWithYearMoney<R extends CapPassRow>(
  ...request: Parameters<typeof capAtYearRate<R>>
) {
  const [rows, household, jobs, salaryProfiles, whatIf] = request;
  const { asOf, activeJobs, payOf } = requestJobs(
    household,
    jobs,
    salaryProfiles,
    whatIf,
  );
  // This tax year's checks count on the pay calendar's day, as withLeftThisYear's do.
  const day = payCalendarDay(asOf);
  const input = thisYearInput(rows, household, jobs, day, activeJobs, payOf);
  const pass = capPassWithYearMoney(rows, { ...household, ...input });
  return { ...pass, jobPay: input.jobSalaries };
}

const overOf = (cap: CappedRowFields["cap"]) => (cap ? cap.overBy : 0);

/** The rows for a save check: each as the pass that leaves it further over (a year's pay, or this
 *  tax year's checks), so a save over in either is refused. */
export function capForSaveCheck<R extends CapPassRow>(
  ...request: Parameters<typeof capAtYearRate<R>>
) {
  const thisYear = capForRequest(...request);
  // Both passes keep the rows' order, so row k is the same row in each.
  return capAtYearRate(...request).map((c, k) =>
    overOf(thisYear[k]!.cap) > overOf(c.cap) ? thisYear[k]! : c,
  );
}

/** The job whose checks a row's part year counts (rowPaySchedule's), or none, by months: a row with
 *  no job of its own is a yearly amount once its person's job ends in `year`. */
function partYearJob<J extends JobRef & JobLike>(
  row: Parameters<typeof rowPaySchedule>[0],
  jobs: readonly J[],
  year: number,
): J | undefined {
  const { job } = rowPaySchedule(row, jobs);
  const ends = job?.endDate != null && dayOf(job.endDate) <= `${year}-12-31`;
  return row.jobId === null && ends ? undefined : job;
}

/** Engine year 0's `partYear` entry by each row's job's checks (partYearJob): its share left and
 *  paid, jobChecksLeft (the contribution pages' too); a limited row's money left, capped less
 *  configured × checks paid (the late-year rule). No schedule (a joint row): by months. */
export function withLeftThisYear<R extends CapPassRow & CappedRowFields>(
  rows: readonly R[],
  household: CapRequestHousehold,
  jobs: readonly CapJob[],
  jobSalaries: readonly JobYearPay[],
): (R & { partYear?: ContributionSpec["partYear"] })[] {
  const payOf = (job: CapJob) => {
    const pay = jobSalaries.find((js) => js.job.id === job.id);
    if (!pay)
      throw new Error(`Job ${job.id} has no pay in the cap pass's input`);
    return pay;
  };
  // The plan's as-of day on the pay calendar: a check that day is paid.
  const asOf = payCalendarDay(household.asOf);
  const year = asOf.getFullYear();
  const input = thisYearInput(rows, household, jobs, asOf, jobs, payOf);
  const thisYear = capEffectiveContribs(rows, { ...household, ...input });
  return rows.map((r, k) => {
    const job = partYearJob(r, jobs, year);
    if (!job?.payPeriod) return r;
    const checks = jobChecksLeft(job, job.payPeriod, asOf);
    const { total, paid, left: share, periods } = checks;
    const shares = { share, paid: safeDivide(paid, periods, 0) };
    const cap = thisYear[k]!.cap;
    if (!cap) return { ...r, partYear: { [year]: shares } };
    const left = Math.max(
      0,
      cap.cappedAnnual - cap.annual * safeDivide(paid, total, 0),
    );
    // Over its limit: this year's configured money on the checks left, less what they hold.
    const over = Math.max(
      0,
      cap.annual * safeDivide(total - paid, total, 0) - left,
    );
    return { ...r, partYear: { [year]: { ...shares, left, over } } };
  });
}

/** A row with the split year's `partYear` entry, by its job's checks through its earner's last day
 *  (none: share 0); a limited row's money min(capped, configured × share) in `baseAnnual`'s money.
 *  A row with no job's schedule (partYearJob) gets none: it runs on the year's work months. */
export function withWorkMonths<
  R extends Parameters<typeof rowPaySchedule>[0] &
    Pick<CappedRowFields, "cap"> & { partYear?: ContributionSpec["partYear"] },
>(
  row: R,
  split: SplitYear | undefined,
): R & { partYear?: ContributionSpec["partYear"] } {
  const job = split && partYearJob(row, split.jobs, split.year);
  if (!split || !job?.payPeriod) return row;
  const lastDay = split.lastDays[job.personId];
  const yearEnd = new Date(Date.UTC(split.year, 11, 31, 12));
  const share = lastDay
    ? jobCheckShare(job, job.payPeriod, yearEnd, lastDay).share
    : 0;
  const entry = row.cap
    ? { share, left: Math.min(row.cap.cappedAnnual, row.cap.annual * share) }
    : { share };
  return { ...row, partYear: { ...row.partYear, [split.year]: entry } };
}

/** A spec's part-year fields: its job's checks left (withLeftThisYear), which year 0 reads, and a
 *  split retirement year's checks (withWorkMonths). With none, its part years run by months. */
export const partYearFields = (
  row: Parameters<typeof withWorkMonths>[0],
  split: SplitYear | undefined,
) => {
  const c = withWorkMonths(row, split);
  return c.partYear ? { partYear: c.partYear } : {};
};

/** An over-limit row's value and yearly money as configured (the cap pass cut it): the engine
 *  caps the configured money each year and overflows the rest. */
export function configuredFields(
  row: Pick<CappedRowFields, "cap"> & {
    contributionValue: string | number | null;
  },
  method: ContributionSpec["method"],
): Pick<ContributionSpec, "configured"> {
  if (!row.cap || row.cap.overBy <= 0) return {};
  const value = toNumber(String(row.contributionValue ?? "0"));
  return {
    configured: {
      value:
        method === "percent_of_salary" ? fractionFromPercent(value) : value,
      baseAnnual: row.cap.annual,
    },
  };
}
