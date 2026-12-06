import { z } from "zod/v4";
import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import { performanceProcedure } from "../../trpc";
import * as schema from "@/lib/db/schema";
import { fitsColumnsOf } from "@/lib/db/column-bounds";
import { toNumber } from "@/lib/utils/numbers";
import {
  captureYearRollups,
  keepCarriedIn,
  lockPerformanceYear,
  syncYearRollups,
} from "@/server/services/performance/performance-rollups";
import { loadPerformanceChecks } from "@/server/services/performance/performance-checks";
import {
  editAccountRow,
  rowGone,
  type AccountEdit,
  type EditPreview,
} from "@/server/services/performance/performance-edit";
import {
  acceptedCheckSchema,
  parseAcceptedChecks,
  parseEstimatedFields,
  perfCheckKindSchema,
  perfFieldSchema,
  PERF_NOTE_MAX,
} from "@/lib/pure/investments/performance-annotations";
import { zDecimal, zId, zInt4, zYear } from "@/lib/utils/zod-fields";
import { isRollupCategory } from "@/lib/config/display-labels";
import { ROLLUP_SENT } from "@/lib/db/shapes/finalize-year-input";
import { recordFill, zFillRecord } from "@/server/services/sync/fill-ledger";
import type { DbOrTx } from "@/lib/db";
import { stampPerformanceUpdated } from "@/server/services/performance/last-updated";

/** Thrown inside a preview's transaction to roll it back; caught by the
 *  procedure itself, never sent to the client. */
class DryRunRollback extends Error {}

/** Optional decimal — for partial-update mutations. */
const zDecimalOpt = zDecimal.optional();
const accountRowBounds = fitsColumnsOf(schema.accountPerformance);

const annualUpdateInput = z.object({
  // A row built on read has id -1; the mutation answers it NOT_FOUND.
  id: zInt4,
  beginningBalance: zDecimalOpt,
  totalContributions: zDecimalOpt,
  yearlyGainLoss: zDecimalOpt,
  endingBalance: zDecimalOpt,
  annualReturnPct: zDecimal.nullable().optional(),
  employerContributions: zDecimalOpt,
  fees: zDecimalOpt,
  distributions: zDecimalOpt,
  rollovers: zDecimalOpt,
});

const accountUpdateInput = z.object({
  id: zId,
  beginningBalance: zDecimalOpt,
  totalContributions: zDecimalOpt,
  yearlyGainLoss: zDecimalOpt,
  endingBalance: zDecimalOpt,
  annualReturnPct: zDecimal.nullable().optional(),
  employerContributions: zDecimalOpt,
  fees: zDecimalOpt,
  distributions: zDecimalOpt,
  rollovers: zDecimalOpt,
});

const accountCreateInput = z.object({
  year: zYear,
  performanceAccountId: zId,
  beginningBalance: zDecimal,
  totalContributions: zDecimal,
  yearlyGainLoss: zDecimal,
  endingBalance: zDecimal,
  annualReturnPct: zDecimal.nullable().optional(),
  employerContributions: zDecimal.default("0"),
  fees: zDecimal.default("0"),
  distributions: zDecimal.default("0"),
  rollovers: zDecimal.default("0"),
  isActive: z.boolean().default(true),
});

export const yearRecordProcedures = {
  /**
   * Edit a year's category totals row (it takes no lifetime fields): an open row's lifetimes move by its
   * flows' change, under the year's lock in one transaction. Stamps the performance date.
   * Refuses a row that isn't stored and a rollup row (the server adds a rollup up).
   */
  updateAnnual: performanceProcedure
    .input(
      annualUpdateInput.superRefine(fitsColumnsOf(schema.annualPerformance)),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...fields } = input;
      const updates: Record<string, string | null> = {};
      for (const [key, value] of Object.entries(fields)) {
        if (value !== undefined /* superjson keeps a key sent as undefined */) {
          updates[key] = value;
        }
      }
      if (Object.keys(updates).length === 0) return { ok: true };

      await ctx.db.transaction(async (tx) => {
        const [located] = await tx
          .select({ year: schema.annualPerformance.year })
          .from(schema.annualPerformance)
          .where(eq(schema.annualPerformance.id, id));
        if (!located) throw rowGone();
        // The year's lock before the read the lifetime move starts from, so a
        // concurrent rebuild of the year can't rewrite the row between the steps.
        await lockPerformanceYear(tx, located.year);
        const [before] = await tx
          .select()
          .from(schema.annualPerformance)
          .where(eq(schema.annualPerformance.id, id));
        if (!before) throw rowGone();
        if (isRollupCategory(before.category))
          throw new TRPCError({ code: "BAD_REQUEST", message: ROLLUP_SENT });
        await tx
          .update(schema.annualPerformance)
          .set(updates)
          .where(eq(schema.annualPerformance.id, id));
        await keepCarriedIn(tx, before);
        await stampPerformanceUpdated(tx);
      });
      return { ok: true };
    }),

  /**
   * Edit one account row via editAccountRow (rows stay balanced, rollups follow).
   * `chainNextYear` moves next year's beginning; `dryRun` returns changes, writes nothing.
   */
  updateAccount: performanceProcedure
    .input(
      accountUpdateInput
        .extend({
          chainNextYear: z.boolean().optional(),
          dryRun: z.boolean().optional(),
        })
        .superRefine(accountRowBounds),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, chainNextYear, dryRun, annualReturnPct, ...fields } = input;
      const edit = Object.fromEntries(
        Object.entries(fields).filter(([, v]) => v !== undefined), // see above
      ) as AccountEdit;
      if (Object.keys(edit).length === 0 && annualReturnPct === undefined)
        return { ok: true, preview: null };
      const run = async (tx: DbOrTx) => {
        if (annualReturnPct !== undefined) {
          const [set] = await tx
            .update(schema.accountPerformance)
            .set({ annualReturnPct })
            .where(eq(schema.accountPerformance.id, id))
            .returning({ id: schema.accountPerformance.id });
          if (!set) throw rowGone();
        }
        return Object.keys(edit).length > 0
          ? editAccountRow(tx, id, edit, { chainNextYear })
          : null;
      };
      if (dryRun) {
        let preview: EditPreview | null = null;
        try {
          await ctx.db.transaction(async (tx) => {
            preview = await run(tx);
            throw new DryRunRollback();
          });
        } catch (e) {
          if (!(e instanceof DryRunRollback)) throw e;
        }
        return { ok: true, preview };
      }
      const preview = await ctx.db.transaction(async (tx) => {
        const p = await run(tx);
        await stampPerformanceUpdated(tx);
        return p;
      });
      return { ok: true, preview };
    }),

  /**
   * An account-year's note, which figures are estimates, and gaps accepted on purpose
   * (each with a reason; the check returns when the gap differs from the accepted one).
   * Not a figure change: the performance timestamp doesn't move.
   */
  annotateAccount: performanceProcedure
    .input(
      z.object({
        id: zId,
        note: z.string().trim().max(PERF_NOTE_MAX).nullable().optional(),
        estimatedFields: z.array(perfFieldSchema).optional(),
        accept: z
          .object({
            kind: perfCheckKindSchema,
            note: acceptedCheckSchema.shape.note,
          })
          .optional(),
        unaccept: perfCheckKindSchema.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      return ctx.db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(schema.accountPerformance)
          .where(eq(schema.accountPerformance.id, input.id));
        if (!row) throw rowGone();
        const accepted = parseAcceptedChecks(row.acceptedChecks);
        if (input.unaccept) delete accepted[input.unaccept];
        if (input.accept) {
          const check = (await loadPerformanceChecks(tx))
            .get(row.id)
            ?.find((c) => c.kind === input.accept!.kind);
          if (!check)
            throw new TRPCError({
              code: "BAD_REQUEST",
              message:
                "There's no such gap on this row any more — nothing to accept.",
            });
          accepted[input.accept.kind] = {
            amount:
              check.kind === "transfers"
                ? toNumber(row.rollovers)
                : check.amount,
            note: input.accept.note,
            on: ctx.scope.today,
          };
        }
        await tx
          .update(schema.accountPerformance)
          .set({
            ...(input.note !== undefined && { note: input.note || null }),
            ...(input.estimatedFields && {
              estimatedFields: parseEstimatedFields(input.estimatedFields),
            }),
            acceptedChecks: accepted,
          })
          .where(eq(schema.accountPerformance.id, row.id));
        return { ok: true };
      });
    }),

  /**
   * Add an account's row for a year, its label, owner and category copied from the performance
   * account; stamps the performance date and returns the row.
   */
  createAccount: performanceProcedure
    .input(accountCreateInput.superRefine(accountRowBounds))
    .mutation(async ({ ctx, input }) => {
      // Look up master account to get denormalized fields
      const [master] = await ctx.db
        .select()
        .from(schema.performanceAccounts)
        .where(eq(schema.performanceAccounts.id, input.performanceAccountId));
      if (!master)
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Performance account ${input.performanceAccountId} not found`,
        });

      const [row] = await ctx.db
        .insert(schema.accountPerformance)
        .values({
          year: input.year,
          institution: master.institution,
          accountLabel: master.accountLabel,
          ownerPersonId: master.ownerPersonId,
          parentCategory: master.parentCategory,
          isActive: input.isActive,
          performanceAccountId: input.performanceAccountId,
          beginningBalance: input.beginningBalance,
          totalContributions: input.totalContributions,
          yearlyGainLoss: input.yearlyGainLoss,
          endingBalance: input.endingBalance,
          annualReturnPct: input.annualReturnPct ?? null,
          employerContributions: input.employerContributions,
          fees: input.fees,
          distributions: input.distributions,
          rollovers: input.rollovers,
        })
        .returning();
      await stampPerformanceUpdated(ctx.db);
      return row;
    }),

  /**
   * Batch-update account_performance rows for the current year.
   * Used by the Update Performance form to save all flow fields in one pass.
   * Annual rollups are recomputed automatically by computeSummary on next query.
   */
  batchUpdateAccounts: performanceProcedure
    .input(
      z.object({
        accounts: z.array(
          z
            .object({
              id: zId,
              /** Omitted: the stored beginning stays. */
              beginningBalance: zDecimal.optional(),
              /** Figures still estimated; omitted: the stored marks stay. */
              estimatedFields: z.array(perfFieldSchema).optional(),
              note: z.string().trim().max(PERF_NOTE_MAX).nullable().optional(),
              totalContributions: zDecimal,
              employerContributions: zDecimal,
              distributions: zDecimal,
              rollovers: zDecimal,
              fees: zDecimal,
              endingBalance: zDecimal,
              yearlyGainLoss: zDecimal,
            })
            .superRefine(accountRowBounds),
        ),
        /** Set when the figures were filled from SimpleFIN: what they
         *  counted, so the next fill adds only what's new. */
        simplefinFill: zFillRecord.optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.accounts.length === 0) return { ok: true };
      await ctx.db.transaction(async (tx) => {
        const years = await tx
          .selectDistinct({ year: schema.accountPerformance.year })
          .from(schema.accountPerformance)
          .where(
            inArray(
              schema.accountPerformance.id,
              input.accounts.map((a) => a.id),
            ),
          )
          .orderBy(schema.accountPerformance.year);
        const before = [];
        // One at a time on the transaction's connection, years ascending
        // (each capture takes its year's lock).
        for (const { year } of years)
          before.push(await captureYearRollups(tx, year));
        for (const account of input.accounts) {
          await tx
            .update(schema.accountPerformance)
            .set({
              ...(account.beginningBalance !== undefined && {
                beginningBalance: account.beginningBalance,
              }),
              ...(account.estimatedFields && {
                estimatedFields: parseEstimatedFields(account.estimatedFields),
              }),
              ...(account.note !== undefined && { note: account.note || null }),
              totalContributions: account.totalContributions,
              employerContributions: account.employerContributions,
              distributions: account.distributions,
              rollovers: account.rollovers,
              fees: account.fees,
              endingBalance: account.endingBalance,
              yearlyGainLoss: account.yearlyGainLoss,
            })
            .where(eq(schema.accountPerformance.id, account.id));
        }
        for (const b of before) await syncYearRollups(tx, b);
        await stampPerformanceUpdated(tx);
        if (input.simplefinFill)
          await recordFill(
            tx,
            "performance",
            input.simplefinFill,
            ctx.scope.asOf,
          );
      });
      return { ok: true };
    }),
};
