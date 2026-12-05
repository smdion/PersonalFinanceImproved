/** Writes of a Salary Profile's stored entries: each in one transaction, the profile read
 *  under its row lock (`lockedRow`), and no new entry for a job that doesn't exist. */
import { eq, inArray } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import { isPostgres, type DbOrTx } from "@/lib/db";
import type { SalaryEntryMap } from "@/lib/pure/household/compensation";
import {
  checkSalaryEntries,
  withUnreadableEntries,
} from "@/lib/db/stored-salary-entries";
import { lockedRow } from "@/server/data/lock-row";
import { log } from "@/lib/logger";
import type { z } from "zod/v4";
import type { salaryEntryWriteSchema } from "@/lib/db/shapes/salary-entry-write";

type SalaryProfileRow = typeof schema.salaryProfiles.$inferSelect;

/** Fields as a save sent them, with a set bonus sent as an amount alone given its year. */
type Dated<E> = {
  [K in keyof E]: K extends "bonusOverride" ? Exclude<E[K], number> : E[K];
};

/** A save's fields as stored: a set bonus sent as an amount alone is set for the request's
 *  household year; one sent with its year is kept. */
export function datedSetBonus<E extends { bonusOverride?: unknown }>(
  fields: E,
  scope: { asOf: Date },
): Dated<E> {
  const { bonusOverride } = fields;
  const year = scope.asOf.getFullYear();
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the one key a number can hold is replaced by its dated object just above
  return (
    typeof bonusOverride === "number"
      ? { ...fields, bonusOverride: { amount: bonusOverride, year } }
      : fields
  ) as Dated<E>;
}

/**
 * Sent entries as stored (each set bonus dated, `datedSetBonus`). Each W-4 status and box 2(c)
 * is a key into the federal withholding bracket table, checked at write time so a mismatch is
 * never stored: BAD_REQUEST names the first entry with no bracket in the save's tax year.
 */
export async function checkedSalaryEntries(
  { db, scope }: { db: DbOrTx; scope: { asOf: Date } },
  sent: Record<string, z.output<typeof salaryEntryWriteSchema>> | undefined,
): Promise<SalaryEntryMap | undefined> {
  const salaries =
    sent &&
    Object.fromEntries(
      Object.entries(sent).map(([job, e]) => [job, datedSetBonus(e, scope)]),
    );
  const entries = Object.entries(salaries ?? {});
  if (entries.length === 0) return salaries;
  const taxYear = scope.asOf.getFullYear();
  const brackets = await db
    .select({
      filingStatus: schema.taxBrackets.filingStatus,
      w4Checkbox: schema.taxBrackets.w4Checkbox,
    })
    .from(schema.taxBrackets)
    .where(eq(schema.taxBrackets.taxYear, taxYear));
  const bracketKeys = new Set(
    brackets.map((b) => `${b.filingStatus}|${b.w4Checkbox}`),
  );

  for (const [jobId, entry] of entries) {
    if (!bracketKeys.has(`${entry.w4FilingStatus}|${entry.w4Box2cChecked}`)) {
      // Missing reference data, not a user mistake — BAD_REQUEST is skipped
      // by errorLoggingMiddleware, so log it explicitly.
      log("error", "tax_brackets_missing", {
        taxYear,
        filingStatus: entry.w4FilingStatus,
        box2c: entry.w4Box2cChecked,
      });
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          `No tax bracket data found for filing status "${entry.w4FilingStatus}" ` +
          `(multiple jobs: ${entry.w4Box2cChecked}) for tax year ${taxYear} — ` +
          `cannot save this entry for job ${jobId}.`,
      });
    }
  }
  return salaries;
}

/** The ids of the jobs that exist, as Salary Profile keys; `keyShare` (PostgreSQL) holds
 *  them until the transaction ends, so a checked job can't be deleted before it commits. */
async function jobKeys(
  tx: DbOrTx,
  keys: readonly string[],
  keyShare: boolean,
): Promise<Set<string>> {
  const ids = keys.map(Number).filter(Number.isSafeInteger);
  if (ids.length === 0) return new Set();
  const query = tx
    .select({ id: schema.jobs.id })
    .from(schema.jobs)
    .where(inArray(schema.jobs.id, ids));
  const rows = await (keyShare && isPostgres()
    ? query.for("key share")
    : query);
  return new Set(rows.map((r) => String(r.id)));
}

/** The jobs that exist among `keys`, read without a lock. */
export function existingJobKeys(
  tx: DbOrTx,
  keys: readonly string[],
): Promise<Set<string>> {
  return jobKeys(tx, keys, false);
}

/** BAD_REQUEST naming each key whose job doesn't exist; the rest stay key-share locked.
 *  Called before any profile lock (lock order: job, then salary profile). */
export async function refuseEntriesWithoutJobs(
  tx: DbOrTx,
  keys: readonly string[],
): Promise<void> {
  const jobs = await jobKeys(tx, keys, true);
  const missing = keys.filter((k) => !jobs.has(k));
  if (missing.length > 0)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `No job ${missing.join(", ")}: a Salary Profile entry needs its job.`,
    });
}

/** Renames a Salary Profile or replaces its entries, under its lock; NOT_FOUND when gone. */
export function updateSalaryProfile(
  db: DbOrTx,
  id: number,
  updates: Partial<typeof schema.salaryProfiles.$inferInsert>,
): Promise<SalaryProfileRow> {
  return db.transaction(async (tx) => {
    if (updates.salaries)
      await refuseEntriesWithoutJobs(tx, Object.keys(updates.salaries));
    const stored = await lockedRow(tx, schema.salaryProfiles, id);
    if (!stored)
      throw new TRPCError({ code: "NOT_FOUND", message: "Profile not found" });
    const { unreadable } = checkSalaryEntries(stored);
    const [row] = await tx
      .update(schema.salaryProfiles)
      .set({
        ...updates,
        ...(updates.salaries && {
          salaries: withUnreadableEntries(unreadable, updates.salaries),
        }),
      })
      .where(eq(schema.salaryProfiles.id, id))
      .returning();
    return row!;
  });
}

/** Reads the profile's entries under its lock and writes what `change` returns (null leaves
 *  them; it may throw to refuse), each entry it can't read kept. NOT_FOUND when gone. */
export function mergeSalaryEntries(
  db: DbOrTx,
  profileId: number,
  change: (
    salaries: SalaryEntryMap,
    tx: DbOrTx,
  ) => SalaryEntryMap | null | Promise<SalaryEntryMap | null>,
): Promise<SalaryProfileRow> {
  return db.transaction(async (tx) => {
    const row = await lockedRow(tx, schema.salaryProfiles, profileId);
    if (!row)
      throw new TRPCError({ code: "NOT_FOUND", message: "Profile not found" });
    const { salaries, unreadable } = checkSalaryEntries(row);
    const next = await change(salaries, tx);
    if (next === null) return row;
    const [updated] = await tx
      .update(schema.salaryProfiles)
      .set({ salaries: withUnreadableEntries(unreadable, next) })
      .where(eq(schema.salaryProfiles.id, profileId))
      .returning();
    return updated!;
  });
}
