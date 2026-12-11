/** One job's year when it ended in the year Paycheck prices, as Paycheck prices it. */
import { calculatePaycheck } from "@/lib/pure/paycheck/per-check";
import { countPeriodsElapsed } from "@/lib/pure/paycheck/pay-periods-in-year";
import { endedJobChecks } from "@/lib/pure/paycheck/ended-job-pay";
import { withheldThroughPeriod } from "@/lib/pure/paycheck/year-schedule";
import { jobScheduleDates } from "@/lib/pure/paycheck/paycheck-input";
import { computeAnnualEarnings } from "@/lib/pure/household/household-income";
import { roundToCents, sumBy } from "@/lib/utils/math";
import { calendarYear } from "@/lib/utils/date";
import {
  jobPaycheckSetup,
  type PaycheckData,
} from "@/server/services/paycheck/paycheck-setup";

/** Why Paycheck can't price an ended job: no withholding table for its W-4 status and step 2(c)
 *  box, no tax data for the year picked, no Salary Profile entry, or no Paycheck job or person. */
export type EndedJobUnpriced =
  "no-table" | "no-tax-year" | "no-salary" | "no-job";

const UNPRICED_TEXT: Record<EndedJobUnpriced, readonly [string, string]> = {
  "no-tax-year": [
    "has no tax data stored for the year picked",
    "Add that year's tax data in Settings → Reference Data, or pick another year.",
  ],
  "no-table": [
    "has no withholding table (Tax Brackets) for its W-4 status and step 2(c) box",
    "Add the table in Settings → Reference Data.",
  ],
  "no-salary": [
    "has no salary in the active Salary Profile",
    "Add its salary on the Paycheck page.",
  ],
  "no-job": [
    "has no matching job or person for Paycheck to price it with",
    "Check the job and its person under Historical → Jobs.",
  ],
};

/** The note for an ended job Paycheck can't price; `counted` says what the page counts instead. */
export function unpricedEndedJobNote(
  job: { employerName: string; endDate: string },
  why: EndedJobUnpriced,
  counted: string,
) {
  const [reason, fix] = UNPRICED_TEXT[why];
  return `The job at ${job.employerName} (ended ${job.endDate}) ${reason}, so ${counted}. ${fix}`;
}

/** An ended job paid to its end from its own Salary Profile entry, no What-If: its year's
 *  earnings (`computeAnnualEarnings`) and federal + FICA withheld, or why it can't be priced. */
export function endedJobYear(
  data: PaycheckData,
  job: PaycheckData["effectiveJobs"][number],
  person: PaycheckData["people"][number],
) {
  // No W-4 status: the job has no entry in the active Salary Profile (an entry is complete).
  if (job.w4FilingStatus == null) return { unpriced: "no-salary" as const };
  if (!data.resolvedTax) return { unpriced: "no-tax-year" as const };
  const dates = jobScheduleDates(job);
  const end = dates.endDate!;
  const ended = jobPaycheckSetup(data, job, person, {
    sandbox: false,
    asOf: end,
  });
  if (!ended) return { unpriced: "no-table" as const };
  const endedPaycheck = calculatePaycheck(ended.paycheckInput);
  const pay = endedJobChecks(
    { ...job, payPeriod: job.payPeriod!, endDate: String(job.endDate) },
    endedPaycheck.bonusEstimate.bonusGross,
  );
  return {
    unpriced: null,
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

/** The year whose ended jobs Paycheck counts: the as-of year (the Projection's year 0), or a
 *  picked year for a person with no current job (a current job's checks are the as-of year's).
 *  Never a stand-in year whose tables price it. */
const endedJobsYear = (data: PaycheckData, currentJobId?: number) =>
  (currentJobId === undefined ? data.input?.taxYearOverride : undefined) ??
  data.asOfDate.getFullYear();

/** A person's jobs ended in `endedJobsYear` but `currentJobId`, each as `endedJobYear` prices
 *  it. `endedWithheld`: their federal + FICA withheld so far; `unpricedNotes`: one per ended job
 *  Paycheck can't price, its pay not counted. */
export function endedJobYears(
  data: PaycheckData,
  person: PaycheckData["people"][number],
  currentJobId?: number,
) {
  const year = endedJobsYear(data, currentJobId);
  const endedJobs = data.effectiveJobs.filter(
    (j) =>
      j.personId === person.id &&
      j.id !== currentJobId &&
      !j.isSpeculative &&
      j.endDate != null &&
      calendarYear(String(j.endDate)) === year,
  );
  const years = endedJobs.map((job) => ({
    job,
    ...endedJobYear(data, job, person),
  }));
  const endedYears = years.flatMap((e) => (e.unpriced === null ? [e] : []));
  return {
    endedJobs,
    endedYears: endedYears.map((e) => e.year),
    undatedBonusEmployers: endedYears
      .filter((e) => e.bonusUndated)
      .map((e) => e.job.employerName),
    endedWithheld: {
      federal: roundToCents(sumBy(endedYears, (e) => e.withheld.federal)),
      fica: roundToCents(sumBy(endedYears, (e) => e.withheld.fica)),
    },
    unpricedNotes: years.flatMap(({ job, unpriced }) =>
      unpriced === null
        ? []
        : [
            unpricedEndedJobNote(
              { ...job, endDate: String(job.endDate).slice(0, 10) },
              unpriced,
              "Paycheck and Taxes don't count its pay this year",
            ),
          ],
    ),
  };
}
