/** The net pay per check an extra-paycheck routing stores: one rule for the saves and the Savings panels. */
import type { DbOrTx } from "@/lib/db";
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

export type ShownNetPay =
  { perCheck: number; missing: null } | { perCheck: null; missing: string };

/** A job's storable net pay per check as its Savings panel shows it, or why it has none. */
export async function shownNetPay(
  db: DbOrTx,
  jobId: number,
  asOfDate: Date,
): Promise<ShownNetPay> {
  const pay = await storableNetPay(db, jobId, asOfDate);
  return "refusal" in pay
    ? { perCheck: null, missing: pay.refusal }
    : { perCheck: pay.netPayPerCheck, missing: null };
}
