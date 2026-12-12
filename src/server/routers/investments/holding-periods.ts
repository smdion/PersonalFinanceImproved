/**
 * Holding history per tracked account (portfolioProcedure): observed periods from daily
 * holdings plus entered ones, kept per part when an account's feeds are linked per part.
 * Rules live in lib/pure/investments/holding-periods.ts.
 */
import { z } from "zod/v4";
import { zId } from "@/lib/utils/zod-fields";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { createTRPCRouter, portfolioProcedure } from "../../trpc";
import * as schema from "@/lib/db/schema";
import {
  historyHolders,
  holderKey,
  isOrphaned,
  validateHoldingPeriod,
} from "@/lib/pure/investments/holding-periods";
import { fetchFundTickers } from "@/lib/sec/client";
import { WriteStopped, nothingChanged } from "@/lib/budget-api/errors";
import { readStoredCredentials } from "@/lib/db/stored-credentials";
import { unreadableCredentialsNote } from "@/lib/config/display-labels";
import { syncSecurityFacts } from "@/server/services/investments/sec-facts";
import { inferSecurityKind } from "@/lib/pure/sync/simplefin-holdings";
import { loadTrackedAccountNames } from "@/server/data/account-names";
import { toFactRows } from "@/server/data/fund-facts";
import { effectiveFacts } from "@/lib/pure/investments/fund-facts";
import {
  loadEnteredPeriods,
  loadHoldingSplits,
  loadObservedPeriods,
} from "@/server/data/investments";
import type { Db } from "@/lib/db";
import { writeStamp } from "@/lib/utils/clock";

const PROBLEM_TEXT: Record<string, string> = {
  weightsDontSum: "The funds' shares must add up to 100%",
  badWeight: "Each fund's share must be above 0% and at most 100%",
  endBeforeStart: "The end date is before the start date",
  overlapsEntered: "This overlaps another period you entered for the account",
  overlapsEnteredPart: "This overlaps another period you entered for this part",
  noFunds: "Add at least one fund",
  duplicateFund: "A fund is listed twice",
};

const periodInput = z.object({
  id: zId.nullable(),
  performanceAccountId: zId,
  /** The part, for an account kept per part; null = the whole account. */
  subKey: z.string().min(1).max(200).nullable().default(null),
  start: z.iso.date(),
  end: z.iso.date().nullable(),
  notes: z.string().trim().max(500).nullable(),
  weights: z
    .array(
      z.object({
        securityId: zId,
        weight: z.number().gt(0).lte(1),
      }),
    )
    .min(1),
});

/** Who an account's history is kept for (historyHolders), with labels. */
async function loadHolders(
  db: Db,
  entered: readonly { performanceAccountId: number; subKey: string | null }[],
) {
  const [{ splits, parts }, names] = await Promise.all([
    loadHoldingSplits(db, entered),
    loadTrackedAccountNames(db),
  ]);
  const holders = historyHolders(
    [...names.keys()],
    splits,
    // Each split account's parts in name order (owner, then kind).
    new Map(
      [...parts].map(([id, p]) => [
        id,
        [...p.labels].sort((a, b) => a[1].localeCompare(b[1])).map(([k]) => k),
      ]),
    ),
  ).map((h) => ({
    ...h,
    label:
      h.subKey === null
        ? splits.has(h.performanceAccountId)
          ? "Whole account"
          : names.get(h.performanceAccountId)!
        : (parts.get(h.performanceAccountId)?.labels.get(h.subKey) ?? h.subKey),
  }));
  return { splits, names, holders };
}

export const investmentHoldingPeriodsRouter = createTRPCRouter({
  /**
   * Periods (observed + entered) per holder (the account, or each part) and their funds.
   * A stored period with no current holder is marked orphaned: shown, never counted.
   */
  listHoldingPeriods: portfolioProcedure.query(async ({ ctx }) => {
    const [observed, entered] = await Promise.all([
      loadObservedPeriods(ctx.db),
      loadEnteredPeriods(ctx.db),
    ]);
    const { splits, names, holders } = await loadHolders(ctx.db, entered);
    const held = new Set(
      holders.map((h) => holderKey(h.performanceAccountId, h.subKey)),
    );
    const periods = [...observed, ...entered].map((p) => ({
      ...p,
      orphaned: isOrphaned(p, held, splits),
    }));
    const ids = [
      ...new Set(periods.flatMap((x) => Object.keys(x.weights).map(Number))),
    ];
    const [funds, factRows] = await Promise.all([
      ctx.db
        .select({
          id: schema.securities.id,
          name: schema.securities.name,
          ticker: schema.securities.ticker,
        })
        .from(schema.securities),
      ids.length
        ? ctx.db
            .select()
            .from(schema.securityFacts)
            .where(inArray(schema.securityFacts.securityId, ids))
        : Promise.resolve([]),
    ]);
    const today = ctx.scope.today;
    return {
      accounts: [...names.entries()].map(([id, label]) => ({
        id,
        label,
        /** Kept per part. */
        split: splits.has(id),
        /** Feeds linked both per part and to the whole account. */
        conflict: splits.get(id)?.conflict ?? false,
      })),
      holders,
      periods: periods.sort(
        (a, b) =>
          a.performanceAccountId - b.performanceAccountId ||
          (a.subKey ?? "").localeCompare(b.subKey ?? "") ||
          a.start.localeCompare(b.start),
      ),
      /** Every known fund — for picking; ones in a period first. */
      funds: funds
        .map((f) => ({
          id: f.id,
          label: f.ticker ? `${f.ticker} — ${f.name}` : f.name,
          inPeriods: ids.includes(f.id),
          /** Fee and mix (funds named in a period only). */
          facts: ids.includes(f.id)
            ? effectiveFacts(
                toFactRows(factRows.filter((r) => r.securityId === f.id)),
                today,
              )
            : null,
        }))
        .sort(
          (a, b) =>
            Number(b.inPeriods) - Number(a.inPeriods) ||
            a.label.localeCompare(b.label),
        ),
    };
  }),

  /** Create or update an entered period with its funds, in one transaction. */
  saveHoldingPeriod: portfolioProcedure
    .input(periodInput)
    .mutation(async ({ ctx, input }) => {
      const { splits, holders } = await loadHolders(
        ctx.db,
        await loadEnteredPeriods(ctx.db),
      );
      const split = splits.get(input.performanceAccountId);
      if (split && input.subKey === null)
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "This account's history is entered per part — pick the part",
        });
      if (
        !holders.some(
          (h) =>
            h.performanceAccountId === input.performanceAccountId &&
            h.subKey === input.subKey,
        )
      )
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: split
            ? "That isn't one of this account's parts"
            : "This account's history is kept for the whole account",
        });
      return ctx.db.transaction(async (tx) => {
        // Overlaps are checked inside the transaction, so two saves at
        // once can't both pass.
        const others = (
          await loadEnteredPeriods(tx, input.performanceAccountId)
        ).filter((x) => x.basis === "user" && x.subKey === input.subKey);
        const problems = validateHoldingPeriod(input, others);
        if (problems.length > 0)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: problems
              .map((p) =>
                p === "overlapsEntered" && input.subKey !== null
                  ? PROBLEM_TEXT.overlapsEnteredPart
                  : (PROBLEM_TEXT[p] ?? p),
              )
              .join("; "),
          });
        const p = schema.holdingPeriods;
        const values = {
          performanceAccountId: input.performanceAccountId,
          subKey: input.subKey,
          startDate: input.start,
          endDate: input.end,
          basis: "user" as const,
          notes: input.notes,
          updatedAt: writeStamp(),
        };
        let id = input.id;
        if (id === null) {
          const [row] = await tx
            .insert(p)
            .values(values)
            .returning({ id: p.id });
          id = row!.id;
        } else {
          const updated = await tx
            .update(p)
            .set(values)
            .where(and(eq(p.id, id), eq(p.basis, "user")))
            .returning({ id: p.id });
          if (updated.length === 0)
            throw new TRPCError({
              code: "NOT_FOUND",
              message: "That period no longer exists",
            });
          await tx
            .delete(schema.holdingPeriodWeights)
            .where(eq(schema.holdingPeriodWeights.holdingPeriodId, id));
        }
        await tx.insert(schema.holdingPeriodWeights).values(
          input.weights.map((w) => ({
            holdingPeriodId: id!,
            securityId: w.securityId,
            weight: w.weight.toFixed(6),
          })),
        );
        return { id };
      });
    }),

  /** Delete a holding period the household entered; an inferred one stays. */
  deleteHoldingPeriod: portfolioProcedure
    .input(z.object({ id: zId }))
    .mutation(async ({ ctx, input }) => {
      // Only entered periods are the household's to delete.
      await ctx.db
        .delete(schema.holdingPeriods)
        .where(
          and(
            eq(schema.holdingPeriods.id, input.id),
            eq(schema.holdingPeriods.basis, "user"),
          ),
        );
      return { ok: true };
    }),

  /**
   * A fund by its public ticker: checked against SEC's fund ticker list
   * (no guessing — an unknown ticker is refused), reusing a row that
   * already has it, then its facts fetched.
   */
  addFundByTicker: portfolioProcedure
    .input(
      z.object({
        ticker: z
          .string()
          .trim()
          .min(1)
          .max(12)
          .transform((t) => t.toUpperCase()),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const s = schema.securities;
      const T = input.ticker;
      const [known] = await ctx.db
        .select({ id: s.id })
        .from(s)
        .where(eq(s.ticker, T));
      if (known) return { id: known.id };
      const [untickered] = await ctx.db
        .select({ id: s.id })
        .from(s)
        .where(and(isNull(s.ticker), sql`upper(${s.sourceSymbol}) = ${T}`));
      if (untickered) return { id: untickered.id };

      const saved = await readStoredCredentials(ctx.db, "sec");
      if (saved.status !== "ok")
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            saved.status === "none"
              ? "Set up SEC fund facts in Settings → Integrations to add funds by ticker, or add it by name"
              : unreadableCredentialsNote("SEC contact", ctx.scope.can),
        });
      const contact = saved.config.contactEmail;
      const tickers = await fetchFundTickers(contact).catch((e: unknown) => {
        throw nothingChanged(e);
      });
      if (!tickers.has(T))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `SEC doesn't list a fund with the ticker ${T}`,
        });
      await ctx.db
        .insert(s)
        .values({
          ticker: T,
          sourceSymbol: T,
          name: T,
          kind: inferSecurityKind(T, ""),
          institution: null,
          sourceDescription: T,
        })
        .onConflictDoNothing();
      const [row] = await ctx.db
        .select({ id: s.id })
        .from(s)
        .where(eq(s.ticker, T));
      await syncSecurityFacts(ctx.db, {
        securityIds: [row!.id],
        now: ctx.scope.asOf,
      }).catch((e: unknown) => {
        // Its facts are unchecked, so the next refresh fetches them.
        throw new WriteStopped(
          `Added ${T}, then fetching its facts failed`,
          "Added the fund; its facts will be fetched on the next refresh.",
          e,
        );
      });
      return { id: row!.id };
    }),

  /**
   * A fund with no public ticker (a workplace plan's own fund), by name.
   * Its fee and mix are entered by hand (setUserFacts).
   */
  addFundByName: portfolioProcedure
    .input(z.object({ name: z.string().trim().min(2).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const s = schema.securities;
      const [existing] = await ctx.db
        .select({ id: s.id })
        .from(s)
        .where(
          and(
            isNull(s.ticker),
            sql`lower(${s.name}) = ${input.name.toLowerCase()}`,
          ),
        );
      if (existing) return { id: existing.id };
      const [row] = await ctx.db
        .insert(s)
        .values({
          name: input.name,
          kind: "plan_fund",
          institution: null,
          sourceDescription: input.name,
        })
        .returning({ id: s.id });
      return { id: row!.id };
    }),
});
