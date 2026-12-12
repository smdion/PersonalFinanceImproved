/** The net pay per check an extra-paycheck routing stores: one rule for the saves and the Savings panels. */
import { asc } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import { isCurrentJob } from "@/server/data/current-jobs";
import {
  computeJobNetPayPerCheck,
  type JobNetPay,
} from "@/server/services/paycheck/job-net-pay";

/** The net pay a save stores, or why there is none: no figure, or one that leaves out an
 *  unknown-type account's deduction or an entry this version can't read (each named). */
export async function storableNetPay(
  db: DbOrTx,
  jobId: number,
  asOfDate: Date,
): Promise<JobNetPay | { refusal: string }> {
  const pay = await computeJobNetPayPerCheck(db, jobId, asOfDate);
  if ("refusal" in pay || pay.unstorableNotes.length === 0) return pay;
  return { refusal: pay.unstorableNotes.join(" ") };
}

/** Each current job's storable net pay per check, or why it has none, keyed by job id. */
export async function listJobNetPays(db: DbOrTx, asOfDate: Date) {
  const jobs = await db
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(isCurrentJob())
    .orderBy(asc(schema.jobs.id));
  const netPays: Record<
    number,
    { perCheck: number; missing: null } | { perCheck: null; missing: string }
  > = {};
  for (const { id } of jobs) {
    const pay = await storableNetPay(db, id, asOfDate);
    netPays[id] =
      "refusal" in pay
        ? { perCheck: null, missing: pay.refusal }
        : { perCheck: pay.netPayPerCheck, missing: null };
  }
  return netPays;
}
