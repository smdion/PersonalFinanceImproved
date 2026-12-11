import {
  thisYearJobPay,
  type SalaryProfileActiveMap,
} from "@/lib/pure/household/compensation";
import type { JobLike } from "@/lib/pure/household/profiles";
import { jobYears } from "@/lib/pure/household/work-months";
import { followedOtherWages } from "@/lib/pure/household/followed-other-pay";
import { jobEarningLines } from "@/lib/pure/paycheck/paycheck-lines";
import { salaryUnreadable } from "@/lib/db/stored-salary-entries";
import { endedJobPay } from "@/lib/pure/paycheck/ended-job-pay";
import type { PaycheckData } from "@/server/services/paycheck/paycheck-setup";
import {
  endedJobYear,
  unpricedEndedJobNote,
  type EndedJobUnpriced,
} from "@/server/services/paycheck/ended-job-year";
import type { RetirementData } from "./load";

type Job = JobLike & { id: number; employerName: string };

/** The plan's job years (`jobYears`) and followed jobs' other pay (`followedOtherWages`) on the
 *  active Salary Profile, and a note per ended or followed job with no entry there: the Projection
 *  counts its pay as $0. An unreadable entry has its own note (`unreadableSalaryNotes`). */
export function payloadJobYears<J extends Job>(
  activeJobs: Parameters<typeof jobYears>[0],
  jobs: readonly J[],
  dates: { retirementYear: number; asOf: Date },
  salaries: SalaryProfileActiveMap,
  data: Pick<RetirementData, "salaryProfileRow" | "allEarnings"> & {
    paycheckData: PaycheckData;
  },
) {
  const unreadable = data.salaryProfileRow?.unreadable;
  const { retirementYear, asOf } = dates;
  // Its entry's base salary, this year's bonus (the set one when there is one), other pay per
  // check (`jobEarningLines`, as Paycheck reads it) and pay calendar.
  const compOf = (id: number) => {
    const entry = salaries.get(id);
    if (!entry) return undefined;
    const { salary, bonusGross } = thisYearJobPay(
      { id },
      salaries,
      undefined,
      asOf.getFullYear(),
    );
    const earnings = jobEarningLines(data.allEarnings, id, entry);
    return { salary, bonusGross, earnings, calendar: entry };
  };
  // An ended job's year-0 wages: Paycheck's federal wages for it (`endedJobYear`, its pre-tax
  // money taken off). One Paycheck can't price counts its pay before pre-tax money
  // (`endedJobPay`), named in a note with the reason (`unpricedWhy`).
  const { paycheckData } = data;
  const unpricedWhy = new Map<number, EndedJobUnpriced>();
  const endedPayOf = (job: J & { endDate: string }) => {
    const comp = compOf(job.id);
    if (!comp) return undefined;
    const paycheckJob = paycheckData.effectiveJobs.find((j) => j.id === job.id);
    const person = paycheckData.people.find(
      (p) => p.id === paycheckJob?.personId,
    );
    const priced =
      paycheckJob && person
        ? endedJobYear(paycheckData, paycheckJob, person)
        : { unpriced: "no-job" as const };
    if (priced.unpriced === null) {
      const { year, bonusUndated } = priced;
      return { wages: year.federalWages, bonusUndated, grossOnly: false };
    }
    unpricedWhy.set(job.id, priced.unpriced);
    const { startDate, endDate } = job;
    const terms = { ...comp.calendar, startDate, endDate };
    const { wages, bonusUndated } = endedJobPay(terms, comp);
    return { wages, bonusUndated, grossOnly: true };
  };
  const years = jobYears(activeJobs, jobs, retirementYear, asOf, endedPayOf);
  const named = (id: number) =>
    !(unreadable && salaryUnreadable(unreadable, id));
  const ended = years.unpricedJobs
    .filter((job) => named(job.id))
    .map(
      (job) =>
        `The job at ${job.employerName} (ended ${job.endDate}) has no salary in the active Salary Profile, so the Projection counts its pay this year as $0. Add its salary on the Paycheck page.`,
    );
  // A followed job (held now, or next to start) with no entry is paid $0 (`resolveCompensation`).
  const followed = jobs.filter((job) =>
    activeJobs.some((a) => a.id === job.id),
  );
  const held = followed
    .filter((job) => !salaries.has(job.id) && named(job.id))
    .map(
      (job) =>
        `The job at ${job.employerName} has no salary in the active Salary Profile, so the Projection counts its pay as $0. Add its salary on the Paycheck page.`,
    );
  // A bonus with no month may be paid after the job's last day, so it isn't counted.
  const undated = years.undatedBonusJobs.map(
    (job) =>
      `The bonus from ${job.employerName} (ended ${job.endDate}) has no month in the active Salary Profile, so the Projection doesn't count it in this year's pay. Give it a month on the Paycheck page to count it.`,
  );
  const grossOnly = years.grossOnlyJobs.map((job) =>
    unpricedEndedJobNote(
      job,
      unpricedWhy.get(job.id)!,
      "the Projection counts its pay this year before its pre-tax money",
    ),
  );
  const other = followedOtherWages(followed, compOf);
  const unsalaried = other.unsalaried.map(
    (job) =>
      `The job at ${job.employerName} has other pay but no salary in the active Salary Profile, so the Projection doesn't count its other pay. Add its salary on the Paycheck page.`,
  );
  const splitMonths = {
    ...years.splitMonths,
    ...(other.byPerson && { otherWagesByPerson: other.byPerson }),
  };
  return {
    ...years,
    splitMonths,
    notes: [...ended, ...held, ...undated, ...grossOnly, ...unsalaried],
  };
}
