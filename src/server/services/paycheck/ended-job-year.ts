/** One job's year when it ended in the tax year, as Paycheck prices it. */
import { calculatePaycheck } from "@/lib/pure/paycheck/per-check";
import { countPeriodsElapsed } from "@/lib/pure/paycheck/pay-periods-in-year";
import { endedJobChecks } from "@/lib/pure/paycheck/ended-job-pay";
import { withheldThroughPeriod } from "@/lib/pure/paycheck/year-schedule";
import { jobScheduleDates } from "@/lib/pure/paycheck/paycheck-input";
import { computeAnnualEarnings } from "@/lib/pure/household/household-income";
import {
  jobPaycheckSetup,
  type PaycheckData,
} from "@/server/services/paycheck/paycheck-setup";

/** An ended job paid to its end from its own Salary Profile entry, no What-If: its year's
 *  earnings (`computeAnnualEarnings`) and federal + FICA withheld. Null when
 *  `jobPaycheckSetup` can't price it. */
export function endedJobYear(
  data: PaycheckData,
  job: PaycheckData["effectiveJobs"][number],
  person: PaycheckData["people"][number],
) {
  const dates = jobScheduleDates(job);
  const end = dates.endDate!;
  const ended = jobPaycheckSetup(data, job, person, {
    sandbox: false,
    asOf: end,
  });
  if (!ended) return null;
  const endedPaycheck = calculatePaycheck(ended.paycheckInput);
  const pay = endedJobChecks(
    { ...job, payPeriod: job.payPeriod!, endDate: String(job.endDate) },
    endedPaycheck.bonusEstimate.bonusGross,
  );
  return {
    bonusUndated: endedPaycheck.bonusUndated,
    // Withheld so far: its checks to today, or to its end when
    // that's passed (the earnings count to the end either way).
    withheld: withheldThroughPeriod(
      endedPaycheck.yearSchedule,
      Math.min(
        countPeriodsElapsed(
          end < data.asOfDate ? end : data.asOfDate,
          job.payPeriod!,
          dates.anchorPayDate,
        ),
        endedPaycheck.periodsPerYear,
      ),
    ),
    year: computeAnnualEarnings({
      salary: ended.salary,
      salaryDivisor: pay.salaryDivisor,
      paycheck: endedPaycheck,
      contributionAccounts: ended.contributionInputs,
      deductions: ended.deductions,
      checks: pay.checks,
      bonusPaid: pay.bonusPaid,
    }),
  };
}
