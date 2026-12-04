/**
 * Salary Profiles: named per-job salary sets, each a complete independent world keyed by jobId;
 * an entry is complete (salary + bonus terms) or absent (DESIGN § The Salary Profile layer).
 */
import { z } from "zod/v4";
import { zId } from "@/lib/utils/zod-fields";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { log } from "@/lib/logger";
import { materializeExtraPaycheckSavings } from "@/server/services/budget/extra-paycheck-materializer";
import { createTRPCRouter } from "../trpc";
import { protectedProcedure, contributionProfileProcedure } from "../trpc";
import * as schema from "@/lib/db/schema";
import { salaryEntrySchema } from "@/lib/db/shapes/json-schemas";
import { salaryEntryWriteSchema } from "@/lib/db/shapes/salary-entry-write";
import type { SalaryEntryMap } from "@/lib/pure/household/compensation";
import { activeProfileId } from "@/server/data/active-profile";
import { checkSalaryEntries } from "@/lib/db/stored-salary-entries";
import { parseKeepingNewKeys } from "@/lib/db/stored-shape";
import { computeJobNetPayPerCheck } from "@/server/services/paycheck/job-net-pay";
import {
  createProfile,
  deleteProfile,
  duplicateProfile,
  setActiveProfile,
} from "@/server/services/profiles/profile-lifecycle";
import { loadSalaryProfileDetail } from "@/server/services/profiles/salary-profile";
import {
  existingJobKeys,
  mergeSalaryEntries,
  refuseEntriesWithoutJobs,
  updateSalaryProfile,
} from "@/server/services/profiles/salary-entry-writes";

/** How much this profile specifies, for the list view's at-a-glance summary. */
function summarizeEntries(salaries: SalaryEntryMap) {
  const entries = Object.values(salaries);
  return {
    pinnedCount: entries.length,
    pinnedSalaryTotal: entries.reduce((s, e) => s + e.salary, 0),
  };
}

/**
 * Refreshes the extraPaycheckRouting net-pay snapshot for jobs with routing configured,
 * only when `profileId` is the globally-active profile (a non-active edit must not
 * rewrite a plan). Returns the refreshed row, or undefined if nothing changed.
 */
async function refreshExtraPaycheckRoutingIfActive(
  { db, scope }: { db: typeof import("@/lib/db").db; scope: { asOf: Date } },
  profileId: number,
): Promise<typeof schema.salaryProfiles.$inferSelect | undefined> {
  try {
    const activeId = await activeProfileId(db, "salary");
    if (activeId !== profileId) return undefined;

    // Re-read the row in its own transaction: a caller's in-memory `salaries`
    // could clobber a concurrent patch to another job on the same profile.
    const refreshedJobs: string[] = [];
    const row = await mergeSalaryEntries(db, profileId, async (read, tx) => {
      refreshedJobs.length = 0;
      const salaries = { ...read };
      const jobs = await existingJobKeys(tx, Object.keys(salaries));
      for (const [jobIdStr, entry] of Object.entries(salaries)) {
        const routing = entry.extraPaycheckRouting;
        if (!routing?.rules.length) continue;
        // One entry whose job is gone (a same-version restore, or a raced write) can't stop the rest.
        if (!jobs.has(jobIdStr)) {
          log("warn", "salary_entry_without_job", { profileId, jobIdStr });
          continue;
        }
        const jobId = Number(jobIdStr);
        const refreshed = await computeJobNetPayPerCheck(tx, jobId, scope.asOf);
        // Wrong to store (an unknown-type deduction or an unreadable entry left out): keep it.
        if (refreshed.unstorableNotes.length > 0) continue;
        salaries[jobIdStr] = {
          ...entry,
          extraPaycheckRouting: {
            ...routing,
            baseNetPayPerCheck: refreshed.netPayPerCheck,
            payPeriod: refreshed.payPeriod,
            anchorPayDate: refreshed.anchorPayDate,
          },
        };
        refreshedJobs.push(jobIdStr);
      }
      return refreshedJobs.length > 0 ? salaries : null;
    });
    const refreshedRow = refreshedJobs.length > 0 ? row : undefined;
    // A new net pay per check changes what the routing rules put into each
    // fund, so the planned transactions they generate follow — as
    // extraPaycheckRouting.save does.
    if (refreshedRow) await materializeExtraPaycheckSavings(db, scope.asOf);
    return refreshedRow;
  } catch (err) {
    // The caller's actual edit (already written before this runs) must not
    // fail just because the best-effort routing-snapshot refresh couldn't
    // resolve (e.g. a mid-edit state with no matching tax bracket yet).
    log("warn", "salary_profile_routing_refresh_failed", {
      profileId,
      error: err instanceof Error ? err.message : String(err),
    });
    return undefined;
  }
}

/**
 * w4FilingStatus + w4Box2cChecked form a composite key into the federal withholding
 * bracket table; validated at write time so a mismatch is never persisted (RULES.md).
 */
async function assertSalaryEntryTaxBracketsExist(
  { db, scope }: { db: typeof import("@/lib/db").db; scope: { asOf: Date } },
  salaries: SalaryEntryMap | undefined,
): Promise<void> {
  const entries = Object.entries(salaries ?? {});
  if (entries.length === 0) return;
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
}

export const salaryProfileRouter = createTRPCRouter({
  /** All salary profiles, oldest first. Real rows only. */
  list: protectedProcedure.query(async ({ ctx }) => {
    const profiles = await ctx.db
      .select()
      .from(schema.salaryProfiles)
      .orderBy(schema.salaryProfiles.createdAt);

    return profiles.map((p) => {
      const salaries = checkSalaryEntries(p).salaries;
      const { pinnedCount, pinnedSalaryTotal } = summarizeEntries(salaries);
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        createdAt: p.createdAt.toISOString(),
        salaries,
        pinnedCount,
        pinnedSalaryTotal,
      };
    });
  }),

  /**
   * One profile plus per-person resolved rows, so the editor can show what
   * this profile actually produces for each job without a second round trip.
   */
  getById: protectedProcedure
    .input(z.object({ id: zId }))
    .query(({ ctx, input }) => loadSalaryProfileDetail(ctx, input)),

  /**
   * Create a profile with EMPTY `salaries`: a new profile never inherits another's entries.
   */
  create: contributionProfileProcedure
    .input(
      z.object({
        name: z.string().min(1).max(100),
        description: z.string().max(500).optional(),
        salaries: z.record(z.string(), salaryEntryWriteSchema).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertSalaryEntryTaxBracketsExist(ctx, input.salaries);
      return createProfile(ctx.db, "salary", input);
    }),

  /**
   * Clone a profile's job entries into a new, inactive profile. Each entry's
   * `extraPaycheckRouting` is reset to `null`: it is a snapshot of the source's net pay,
   * and activating the clone would materialize transactions off it.
   */
  duplicate: contributionProfileProcedure
    .input(
      z.object({
        sourceProfileId: z.number().int(),
        name: z.string().min(1).max(100),
      }),
    )
    .mutation(({ ctx, input }) => duplicateProfile(ctx.db, "salary", input)),

  /** Rename a Salary profile or replace its entries (W-4 brackets checked); the active profile's extra-paycheck routing refreshes. */
  update: contributionProfileProcedure
    .input(
      z.object({
        id: zId,
        name: z.string().min(1).max(100).optional(),
        description: z.string().max(500).nullish(),
        salaries: z.record(z.string(), salaryEntryWriteSchema).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await assertSalaryEntryTaxBracketsExist(ctx, input.salaries);

      const updates: Partial<typeof schema.salaryProfiles.$inferInsert> = {};
      if (input.name !== undefined) updates.name = input.name;
      if (input.description !== undefined)
        updates.description = input.description ?? null;
      if (input.salaries !== undefined) updates.salaries = input.salaries;

      const updated = await updateSalaryProfile(ctx.db, input.id, updates);

      if (input.salaries !== undefined) {
        const refreshed = await refreshExtraPaycheckRoutingIfActive(
          ctx,
          input.id,
        );
        if (refreshed) return refreshed;
      }

      return updated;
    }),

  /**
   * Field-level patch of one job's entry (`unset` clears named keys); the merged result
   * must still be a complete entry. Read-merge-write runs in a transaction holding the
   * profile's row lock, so overlapping patches can't clobber each other. Also creates a new entry.
   */
  patchEntry: contributionProfileProcedure
    .input(
      z.object({
        id: zId,
        jobId: zId,
        fields: salaryEntryWriteSchema.partial(),
        unset: z.array(z.string()).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const updated = await ctx.db.transaction(async (tx) => {
        const key = String(input.jobId);
        await refuseEntriesWithoutJobs(tx, [key]);
        return mergeSalaryEntries(tx, input.id, async (salaries) => {
          const mergedEntry: Record<string, unknown> = { ...salaries[key] };
          for (const field of input.unset ?? []) delete mergedEntry[field];
          Object.assign(mergedEntry, input.fields);

          const parsed = parseKeepingNewKeys(salaryEntrySchema, mergedEntry);
          if (!parsed.success) {
            // Message only, no `cause` — trpc.ts's errorFormatter attaches a
            // `data.zodError` for any BAD_REQUEST caused by a ZodError, and
            // friendlyMutationError prefers that over this message.
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Invalid salary entry after patch: ${parsed.issues[0]?.message}`,
            });
          }

          await assertSalaryEntryTaxBracketsExist(
            { db: tx, scope: ctx.scope },
            { [key]: parsed.data },
          );
          return { ...salaries, [key]: parsed.data };
        });
      });

      const refreshed = await refreshExtraPaycheckRoutingIfActive(
        ctx,
        input.id,
      );
      return refreshed ?? updated;
    }),

  /**
   * Remove one job's entry from a profile entirely — it goes back to
   * contributing $0, the same as a job that was never added. Same
   * transactional read-merge-write pattern as patchEntry.
   */
  removeEntry: contributionProfileProcedure
    .input(z.object({ id: zId, jobId: zId }))
    .mutation(async ({ ctx, input }) => {
      const updated = await mergeSalaryEntries(
        ctx.db,
        input.id,
        ({ [String(input.jobId)]: _removed, ...rest }) => rest,
      );

      const refreshed = await refreshExtraPaycheckRoutingIfActive(
        ctx,
        input.id,
      );
      return refreshed ?? updated;
    }),

  /**
   * Delete a profile. Blocked when it's the last one, the globally-active one, or any
   * Plan still uses it (the scenarios FK is `set null`).
   */
  delete: contributionProfileProcedure
    .input(z.object({ id: zId }))
    .mutation(({ ctx, input }) => deleteProfile(ctx.db, "salary", input.id)),

  /**
   * Mark a profile as the globally-active one, or clear the setting with `id: null`;
   * see contributionProfile.setActive for why it isn't settings.appSettings.upsert.
   */
  setActive: contributionProfileProcedure
    .input(z.object({ id: zId.nullable() }))
    .mutation(({ ctx, input }) => setActiveProfile(ctx.db, "salary", input.id)),
});
