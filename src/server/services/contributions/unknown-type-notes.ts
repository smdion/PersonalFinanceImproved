/** Stored contribution accounts the readers outside the projection note, each named: one of a type
 *  this version doesn't know (left out), a joint one with no job on Payroll Deduction (read as
 *  outside payroll), and one with no pay to run on (read as $0). */
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import type { ContributionMethod } from "@/lib/config/enum-values";
import { logWarnOnce } from "@/lib/logger";
import { getAllPeople } from "@/server/data/people";
import { getActiveContributionAccountsByType } from "@/server/data/contribution-accounts";
import {
  contributionsByType,
  unknownTypeContributionNote,
} from "@/lib/pure/accounts/tax-buckets/unknown-type-rows";
import { contributionAccountName } from "@/server/services/contributions/account-name";
import {
  jointPayrollReadNote,
  jointPercentReadNote,
  noPayScheduleNote,
  noSalaryNote,
} from "@/lib/config/display-labels";
import {
  isJointPayrollRow,
  isJointPercentRow,
  rowPaySchedule,
} from "@/lib/pure/contributions/row-pay";
import type { jointRowAmounts } from "@/lib/pure/contributions/row-amounts";
import { filterActiveJobs } from "@/lib/pure/household/profiles";

type ContributionAccountRow = typeof schema.contributionAccounts.$inferSelect;

/** One text per account in `rows`, each named as the Contributions page
 *  names it and worded by `word`; no rows, no reads. */
async function accountTexts(
  db: DbOrTx,
  rows: readonly ContributionAccountRow[],
  word: (name: string, accountType: string) => string,
): Promise<string[]> {
  if (rows.length === 0) return [];
  const [people, jobs, performanceAccounts] = await Promise.all([
    getAllPeople(db),
    db.select().from(schema.jobs),
    db.select().from(schema.performanceAccounts),
  ]);
  const performanceAccountsById = new Map(
    performanceAccounts.map((p) => [p.id, p]),
  );
  const nameMap = new Map(people.map((p) => [p.id, p.name]));
  return rows.map((row) =>
    word(
      contributionAccountName(row, { performanceAccountsById, jobs }, nameMap),
      row.accountType,
    ),
  );
}

/** The known active accounts in id order, as a page that reads them itself
 *  (Contributions, Paycheck) takes them, and the note for each unknown one and
 *  each joint one with no job on Payroll Deduction (isJointPayrollRow). */
export async function loadPageContributionAccounts(db: DbOrTx) {
  const { known, unknown } = await getActiveContributionAccountsByType(db);
  const notes = await accountTexts(db, unknown, unknownTypeContributionNote);
  const jointPayroll = known.filter(isJointPayrollRow);
  notes.push(...(await accountTexts(db, jointPayroll, jointPayrollReadNote)));
  return { known, notes };
}

/** The note for each active row, as a page reads it, that counts as $0 for want of pay on `asOf`
 *  (noPayThisYear): a joint percent row, a per-check row with no single schedule, or a person's
 *  percent row with no job's pay (`noPay`). */
export async function incompleteRowNotes(
  db: DbOrTx,
  rows: readonly (ContributionAccountRow & {
    contributionMethod?: ContributionMethod | null;
  })[],
  jobs: Parameters<typeof jointRowAmounts>[1],
  asOf: Date,
): Promise<string[]> {
  const activeJobs = filterActiveJobs(jobs, asOf);
  const active = rows.filter((r) => r.isActive);
  const scheduleOf = (r: (typeof active)[number]) =>
    rowPaySchedule(r, activeJobs);
  const joint = active.filter(isJointPercentRow);
  const percent = active.filter((r) => scheduleOf(r).noPay);
  const perCheck = active.filter(
    (r) => scheduleOf(r).incomplete && !isJointPercentRow(r),
  );
  return [
    ...(await accountTexts(db, joint, jointPercentReadNote)),
    ...(await accountTexts(db, perCheck, noPayScheduleNote)),
    ...(await accountTexts(db, percent, noSalaryNote)),
  ];
}

/** Why a job's net pay per check can't be figured: its deduction for an
 *  account of an unknown type isn't counted, so a stored figure would be
 *  too high. */
function unknownTypeDeductionNote(name: string, accountType: string): string {
  return `${name} is saved as account type "${accountType}", which this version doesn't know, so its paycheck deduction can't be counted and the net pay per check isn't saved. Update Ledgr to a version that knows this type.`;
}

/** A job's and its person's accounts (`job`, `personal`) of a known type,
 *  and why its net pay can't be stored (`notes`, logged) when one isn't. */
export async function jobContributionsByType(
  db: DbOrTx,
  rows: { job: ContributionAccountRow[]; personal: ContributionAccountRow[] },
) {
  const job = contributionsByType(rows.job);
  const personal = contributionsByType(rows.personal);
  const unknown = [...job.unknown, ...personal.unknown];
  const notes = await accountTexts(db, unknown, unknownTypeDeductionNote);
  if (unknown.length > 0)
    logWarnOnce(
      "net_pay_unknown_account_type",
      unknown.map((r) => r.id).join(),
      {
        accountIds: unknown.map((r) => r.id),
      },
    );
  return { job: job.known, personal: personal.known, notes };
}
