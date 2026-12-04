/** An ended job's pay in the year it ended: the checks it paid through its last day, a dated
 *  bonus paid by then and its taxable other pay. Paycheck's ended-job year and the Projection's
 *  year-0 wages read it. */
import { getPeriodsPerYear } from "../../config/pay-periods";
import { bonusOnSchedule } from "./bonus-check";
import { checksPaidYtd, countPeriodsElapsed } from "./pay-periods-in-year";
import { type JobForPaycheckInput, jobScheduleDates } from "./paycheck-input";
import { checkShare, salaryDivisor } from "./year-paydays";
import { yearOtherPay } from "./paycheck-lines";
import type { EarningLine } from "./paycheck.types";

/** A job's pay calendar and bonus date, from its Salary Profile entry. */
export type EndedJobCalendar = Pick<
  JobForPaycheckInput,
  "salaryDivisor" | "anchorPayDate" | "bonusMonth" | "bonusDayOfMonth"
> & { payPeriod: NonNullable<JobForPaycheckInput["payPeriod"]> };

/** Its calendar, its start and its last day (date-only, YYYY-MM-DD, as stored). */
type EndedJob = EndedJobCalendar &
  Pick<JobForPaycheckInput, "startDate"> & { endDate: string };

/** Its Salary Profile pay: base salary, this year's bonus and its other pay per check. */
export type EndedJobTerms = {
  salary: number;
  bonusGross: number;
  earnings: readonly EarningLine[];
};

/**
 * Its checks from the year's start (or its own) to its last day, its salary divisor, and whether
 * its bonus is paid: dated on or before its last day (an undated one isn't counted).
 */
export function endedJobChecks(job: EndedJob, bonusGross: number) {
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
  return { checks, salaryDivisor: divisor, bonusPaid, bonusUndated };
}

/** Its checks (`endedJobChecks`) and `wages`: salary × checks ÷ divisor, its bonus when paid,
 *  and its federal-taxable other pay on those checks (Paycheck's federal wages before pre-tax). */
export function endedJobPay(job: EndedJob, terms: EndedJobTerms) {
  const paid = endedJobChecks(job, terms.bonusGross);
  const { checks, salaryDivisor: divisor, bonusPaid } = paid;
  const { otherFederalTaxable } = yearOtherPay(terms.earnings, checks);
  const bonus = bonusPaid ? terms.bonusGross : 0;
  const salary = terms.salary * checkShare(checks, divisor);
  return { ...paid, wages: salary + bonus + otherFederalTaxable };
}
