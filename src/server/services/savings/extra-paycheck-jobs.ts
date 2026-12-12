/** The current jobs the extra-paycheck routing editors and notes list, each with its routing. */
import { asc } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { isCurrentJob } from "@/server/data/current-jobs";
import { loadEffectiveSalaryProfile } from "@/server/services/profiles/salary-profile";
import {
  shownNetPay,
  type ShownNetPay,
} from "@/server/services/paycheck/storable-net-pay";

/** Each current job's routing, schedule and person, and with `withNetPay` its net pay per
 *  check (worked out only then: the Savings panels ask, the other pages don't). */
export async function listExtraPaycheckJobs(
  db: DbOrTx,
  asOfDate: Date,
  withNetPay: boolean,
) {
  const jobs = await db
    .select({
      id: schema.jobs.id,
      personId: schema.jobs.personId,
      employerName: schema.jobs.employerName,
    })
    .from(schema.jobs)
    .where(isCurrentJob())
    .orderBy(asc(schema.jobs.personId), asc(schema.jobs.id));
  const people = await db
    .select({ id: schema.people.id, name: schema.people.name })
    .from(schema.people);
  const personMap = new Map(people.map((p) => [p.id, p.name]));
  // Prefer the routing snapshot's frozen payPeriod/anchorPayDate so job corrections
  // don't change saved rules; without one, resolve live from the active Salary
  // Profile entry. `null` = no snapshot AND no active entry for this job.
  const salaryProfileActiveMap = await loadEffectiveSalaryProfile(db, null);
  const netPays = new Map<number, ShownNetPay>();
  if (withNetPay)
    for (const { id } of jobs)
      netPays.set(id, await shownNetPay(db, id, asOfDate));
  return jobs.map((j) => {
    const entry = salaryProfileActiveMap.get(j.id);
    const extraPaycheckRouting = entry?.extraPaycheckRouting ?? null;
    const netPay = netPays.get(j.id);
    return {
      ...j,
      ...(netPay ? { netPay } : {}),
      extraPaycheckRouting,
      payPeriod: extraPaycheckRouting?.payPeriod ?? entry?.payPeriod ?? null,
      anchorPayDate:
        extraPaycheckRouting?.anchorPayDate !== undefined
          ? extraPaycheckRouting.anchorPayDate
          : (entry?.anchorPayDate ?? null),
      personName: personMap.get(j.personId) ?? "Unknown",
    };
  });
}
