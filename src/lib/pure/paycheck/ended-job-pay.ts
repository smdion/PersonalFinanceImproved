/** An ended job's pay in the year it ended: the checks it paid through its last day and a dated
 *  bonus paid by then. Paycheck's ended-job year and the Projection's year-0 wages read it. */
import { getPeriodsPerYear } from "../../config/pay-periods";
import { bonusOnSchedule } from "./bonus-check";
import { checksPaidYtd, countPeriodsElapsed } from "./pay-periods-in-year";
import { type JobForPaycheckInput, jobScheduleDates } from "./paycheck-input";
import { checkShare, salaryDivisor } from "./year-paydays";

/** A job's pay calendar and bonus date, from its Salary Profile entry. */
export type EndedJobCalendar = Pick<
  JobForPaycheckInput,
  "salaryDivisor" | "anchorPayDate" | "bonusMonth" | "bonusDayOfMonth"
> & { payPeriod: NonNullable<JobForPaycheckInput["payPeriod"]> };

/** Its calendar, its start and its last day (date-only, YYYY-MM-DD, as stored). */
type EndedJob = EndedJobCalendar &
  Pick<JobForPaycheckInput, "startDate"> & { endDate: string };

/**
 * Its checks from the year's start (or its own) to its last day, each the salary ÷ its divisor,
 * and its bonus when dated on or before its last day (an undated one isn't counted). `gross`:
 * salary × checks ÷ divisor, plus that bonus.
 */
export function endedJobPay(job: EndedJob, salary: number, bonusGross: number) {
  const dates = jobScheduleDates(job);
  const end = new Date(`${job.endDate.slice(0, 10)}T12:00:00Z`);
  const calendar = {
    asOfDate: end,
    payPeriod: job.payPeriod,
    anchorPayDate: dates.anchorPayDate,
  };
  const checks = checksPaidYtd(
    end,
    job.payPeriod,
    dates.anchorPayDate,
    getPeriodsPerYear(job.payPeriod),
    job.startDate,
  );
  const divisor = salaryDivisor({
    ...calendar,
    ...(job.salaryDivisor ? { salaryDivisor: job.salaryDivisor } : {}),
  });
  const { bonusPeriod, bonusUndated } = bonusOnSchedule(
    {
      ...calendar,
      startDate: dates.startDate,
      endDate: end,
      bonusMonth: job.bonusMonth ?? null,
      bonusDayOfMonth: job.bonusDayOfMonth ?? null,
    },
    bonusGross,
  );
  const bonusPaid =
    bonusPeriod !== null &&
    bonusPeriod <= countPeriodsElapsed(end, job.payPeriod, dates.anchorPayDate);
  return {
    checks,
    salaryDivisor: divisor,
    bonusPaid,
    bonusUndated,
    gross: salary * checkShare(checks, divisor) + (bonusPaid ? bonusGross : 0),
  };
}
