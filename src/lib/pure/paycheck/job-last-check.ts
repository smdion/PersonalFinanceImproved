/** A job's checks this year: the year schedule's rows before its start and after its last check are empty. */
import type { PaycheckInput } from "./paycheck.types";
import {
  checksPaidYtd,
  countPeriodsElapsed,
  periodsBeforeStart,
  periodsElapsedYtd,
} from "./pay-periods-in-year";
import { safeDivide } from "@/lib/utils/math";
import { yearPaydays } from "./year-paydays";
import { getPeriodsPerYear } from "../../config/pay-periods";
import { type JobForPaycheckInput, jobScheduleDates } from "./paycheck-input";

type JobEnd = Pick<
  PaycheckInput,
  "asOfDate" | "payPeriod" | "anchorPayDate" | "endDate"
>;

/** The job's last day when it falls in the schedule's year (`asOfDate`'s), else null. */
export function lastDayThisYear(input: JobEnd): Date | null {
  const end = input.endDate;
  return end && end.getUTCFullYear() === input.asOfDate.getUTCFullYear()
    ? end
    : null;
}

/**
 * The job's last check this year (as of `asOfDate`'s year): the paydays
 * through its last day when it ends this year, else the year's last check.
 */
export function lastCheckThisYear(input: JobEnd): number {
  const paydays = yearPaydays(input);
  const end = lastDayThisYear(input);
  if (!end) return paydays;
  return Math.min(
    paydays,
    countPeriodsElapsed(end, input.payPeriod, input.anchorPayDate),
  );
}

/** A job's checks in `asOfDate`'s year: the paydays before its start, its last check and the
 *  checks it pays this year (`total`); counted up to `lastAllowed` when given (the cap pass's
 *  year is the pay schedule's periods). */
export function jobChecksThisYear(
  input: JobEnd & Pick<PaycheckInput, "startDate">,
  lastAllowed = Infinity,
) {
  const beforeStart = periodsBeforeStart(
    input.asOfDate,
    input.payPeriod,
    input.anchorPayDate,
    input.startDate,
  );
  const lastCheck = Math.min(lastCheckThisYear(input), lastAllowed);
  return {
    beforeStart,
    lastCheck,
    total: Math.max(0, lastCheck - beforeStart),
  };
}

export type JobChecks = ReturnType<typeof jobChecksThisYear>;

/** A job's checks in `asOfDate`'s year (through `lastDay` when given, else its own end) on its pay
 *  schedule's periods, where an extra payday (a 27th or 53rd) adds no money: their share of them. */
export function jobCheckShare(
  job: Pick<JobForPaycheckInput, "anchorPayDate" | "startDate" | "endDate">,
  payPeriod: PaycheckInput["payPeriod"],
  asOfDate: Date,
  lastDay?: string,
) {
  const periods = getPeriodsPerYear(payPeriod);
  const dates = jobScheduleDates(lastDay ? { ...job, endDate: lastDay } : job);
  const checks = jobChecksThisYear({ asOfDate, payPeriod, ...dates }, periods);
  return { ...checks, dates, periods, share: checks.total / periods };
}

/** A job's checks paid by `asOfDate` this year (at most its `total`) and the share still to come,
 *  `left`: its checks after `asOfDate` over its schedule's year of checks (jobCheckShare's unit). */
export function jobChecksLeft(
  job: Parameters<typeof jobCheckShare>[0],
  payPeriod: PaycheckInput["payPeriod"],
  asOfDate: Date,
) {
  const checks = jobCheckShare(job, payPeriod, asOfDate);
  const { total, periods, dates } = checks;
  const paid = Math.min(
    total,
    checksPaidYtd(
      asOfDate,
      payPeriod,
      dates.anchorPayDate,
      periods,
      dates.startDate,
    ),
  );
  return { ...checks, paid, left: safeDivide(total - paid, periods, 0) };
}

/** A row's share of a year's checks still to come: its job's (jobChecksLeft); with no job's
 *  schedule, the year's paydays left, estimated from the month. */
export function rowChecksLeft(
  job:
    | (Parameters<typeof jobCheckShare>[0] & {
        payPeriod: PaycheckInput["payPeriod"] | null | undefined;
      })
    | undefined,
  asOfDate: Date,
  periodsPerYear: number,
): number {
  if (job?.payPeriod) return jobChecksLeft(job, job.payPeriod, asOfDate).left;
  const elapsed = periodsElapsedYtd(asOfDate, "", null, periodsPerYear);
  return safeDivide(Math.max(0, periodsPerYear - elapsed), periodsPerYear, 1);
}
