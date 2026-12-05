import {
  thisYearJobPay,
  type SalaryProfileActiveMap,
} from "@/lib/pure/household/compensation";
import type { JobLike } from "@/lib/pure/household/profiles";
import { jobYears } from "@/lib/pure/household/work-months";
import { followedOtherWages } from "@/lib/pure/household/followed-other-pay";
import { jobEarningLines } from "@/lib/pure/paycheck/paycheck-lines";
import { salaryUnreadable } from "@/lib/db/stored-salary-entries";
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
  data: Pick<RetirementData, "salaryProfileRow" | "allEarnings">,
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
  const years = jobYears(activeJobs, jobs, retirementYear, asOf, compOf);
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
    notes: [...ended, ...held, ...undated, ...unsalaried],
  };
}
