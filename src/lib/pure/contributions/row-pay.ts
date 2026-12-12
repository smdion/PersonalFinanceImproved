/** The pay a contribution row runs on: its per-check schedule, and the household's joint rows. */
import type {
  AccountOwnership,
  ContributionMethod,
  EmployerMatchType,
} from "@/lib/config/enum-values";
import { getPeriodsPerYear } from "@/lib/config/pay-periods";
import { personJobIn } from "@/lib/pure/household/profiles";

/** A job as a contribution row's pay schedule reads it. */
export type JobRef = {
  id: number;
  personId: number;
  payPeriod: string | undefined;
};

/** A joint row the household pays; a joint row tied to a job sits in that job's rows. */
export function isHouseholdJointRow(row: {
  ownership: AccountOwnership;
  jobId: number | null;
}): boolean {
  return row.ownership === "joint" && row.jobId === null;
}

/** A household joint row has no pay of its own, so it can take neither a percent of salary nor a
 *  match on a percent of its contribution: refused at save, and a stored one reads $0, flagged. */
export function isJointPercentRow(row: {
  ownership: AccountOwnership;
  jobId: number | null;
  contributionMethod?: string | null;
  employerMatchType: string | null;
}): boolean {
  return (
    isHouseholdJointRow(row) &&
    (row.contributionMethod === "percent_of_salary" ||
      row.employerMatchType === "percent_of_contribution")
  );
}

/** A row's Payroll Deduction election as saved: its own flag, or, when unset, whether it has a job.
 *  The account editors show it; money reads isPaidThroughPayroll. */
export function payrollElection(row: {
  isPayrollDeducted?: boolean | null;
  jobId: number | null;
}): boolean {
  return row.isPayrollDeducted ?? row.jobId !== null;
}

/** A household joint row set to Payroll Deduction: it has no paycheck to take the money from, so a
 *  save refuses one, and a stored one reads as outside payroll, with a note. */
export function isJointPayrollRow(
  row: Parameters<typeof payrollElection>[0] &
    Parameters<typeof isHouseholdJointRow>[0],
): boolean {
  return isHouseholdJointRow(row) && payrollElection(row);
}

/** A row's job and per-check schedule: its own job's; with none, its person's (personJobIn); a
 *  household joint row, the one all active jobs share. `incomplete` ($0, flagged): a per-check row
 *  with none, or a joint percent. 0 is never divided by. `noPay`: see RowPaySchedule. */
export function rowPaySchedule<J extends JobRef>(
  row: {
    contributionMethod?: ContributionMethod | null;
    jobId: number | null;
    personId: number | null;
    ownership: AccountOwnership;
    employerMatchType: EmployerMatchType | null;
  },
  activeJobs: readonly J[],
): RowPaySchedule<J> {
  const joint = isHouseholdJointRow(row);
  const personJob = personJobIn(activeJobs, row.personId, (j) => j.personId);
  const jobs =
    row.jobId !== null
      ? activeJobs.filter((j) => j.id === row.jobId)
      : joint
        ? activeJobs
        : personJob
          ? [personJob]
          : [];
  const schedules = new Set(jobs.flatMap((j) => j.payPeriod ?? []));
  const [only] = schedules;
  const periodsPerYear =
    only !== undefined && schedules.size === 1 ? getPeriodsPerYear(only) : 0;
  const incomplete =
    (periodsPerYear === 0 && row.contributionMethod === "fixed_per_period") ||
    isJointPercentRow(row);
  // A profile entry that omits the method reads as a percent (annualContributionWithBonus).
  const noPay =
    !incomplete &&
    periodsPerYear === 0 &&
    (row.contributionMethod ?? "percent_of_salary") === "percent_of_salary";
  return {
    periodsPerYear,
    incomplete,
    noPay,
    job: joint ? undefined : jobs[0],
  };
}

/** rowPaySchedule's answer. `noPay`: a person's percent row with no job's Salary Profile pay this
 *  year ($0 now, flagged). The projection keeps it: a later salary (a profile switch) pays it. */
export type RowPaySchedule<J> = {
  periodsPerYear: number;
  incomplete: boolean;
  noPay: boolean;
  job: J | undefined;
};

/** Whether a row reads $0 this year for want of pay: incomplete, or a percent with no pay. */
export function noPayThisYear(schedule: RowPaySchedule<unknown>): boolean {
  return schedule.incomplete || schedule.noPay;
}
