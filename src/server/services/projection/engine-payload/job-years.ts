import {
  resolveCompensation,
  type SalaryProfileActiveMap,
} from "@/lib/pure/household/compensation";
import type { JobLike } from "@/lib/pure/household/profiles";
import { jobYears } from "@/lib/pure/household/work-months";
import {
  salaryUnreadable,
  type UnreadableSalaryEntries,
} from "@/lib/db/stored-salary-entries";

type Job = JobLike & { id: number; employerName: string };

/** The plan's job years (`jobYears`) on the active Salary Profile's salaries, and a note per ended
 *  or followed job with no entry there: the Projection counts its pay as $0. An entry the read left
 *  out (`unreadable`) has its own note (`unreadableSalaryNotes`), so it gets none here. */
export function payloadJobYears<J extends Job>(
  activeJobs: Parameters<typeof jobYears>[0],
  jobs: readonly J[],
  dates: { retirementYear: number; asOf: Date },
  salaries: SalaryProfileActiveMap,
  unreadable: UnreadableSalaryEntries | undefined,
) {
  const salaryOf = (id: number) =>
    salaries.has(id) ? resolveCompensation(salaries, id).salary : undefined;
  const { retirementYear, asOf } = dates;
  const years = jobYears(activeJobs, jobs, retirementYear, asOf, salaryOf);
  const named = (id: number) =>
    !(unreadable && salaryUnreadable(unreadable, id));
  const ended = years.unpricedJobs
    .filter((job) => named(job.id))
    .map(
      (job) =>
        `The job at ${job.employerName} (ended ${job.endDate}) has no salary in the active Salary Profile, so the Projection counts its pay this year as $0. Add its salary on the Paycheck page.`,
    );
  // A followed job (held now, or next to start) with no entry is paid $0 (`resolveCompensation`).
  const held = jobs
    .filter((job) => activeJobs.some((a) => a.id === job.id))
    .filter((job) => !salaries.has(job.id) && named(job.id))
    .map(
      (job) =>
        `The job at ${job.employerName} has no salary in the active Salary Profile, so the Projection counts its pay as $0. Add its salary on the Paycheck page.`,
    );
  return { ...years, notes: [...ended, ...held] };
}
