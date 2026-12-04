/** Brokerage router for managing taxable investment goals and API-linked account balances. */
import { eq, asc, sql } from "drizzle-orm";
import { z } from "zod/v4";
import {
  createTRPCRouter,
  protectedProcedure,
  brokerageProcedure,
} from "../trpc";
import * as schema from "@/lib/db/schema";
import { fitsColumnsOf } from "@/lib/db/column-bounds";
import { toNumber } from "@/lib/utils/numbers";
import {
  getApiAccountBalanceMap,
  resolveAccountBalance,
} from "@/server/services/sync/api-balance-resolution";
import { getActiveBudgetApi, getApiConnection } from "@/lib/budget-api";
import { zDecimal, zYear } from "@/lib/utils/zod-fields";
import { firstRow } from "@/lib/utils/first-row";
import { listBrokerageGoals } from "@/server/data/brokerage-goals";
import { getSnapshotRows } from "@/server/data/snapshot-rows";

/** Positive decimal amount — brokerage goal targets must be > 0. */
const zPositiveDecimal = zDecimal.refine((v) => Number(v) > 0);
const goalBounds = fitsColumnsOf(schema.brokerageGoals);

export const brokerageRouter = createTRPCRouter({
  // ══ GOALS ══

  /** The active brokerage goals, by target year then priority. */
  listGoals: protectedProcedure.query(({ ctx }) => listBrokerageGoals(ctx)),

  createGoal: brokerageProcedure
    .input(
      z
        .object({
          name: z.string().min(1),
          targetAmount: zPositiveDecimal,
          targetYear: zYear.min(new Date().getFullYear()),
          priority: z.number().int().default(0),
          notes: z.string().nullable().optional(),
        })
        .superRefine(goalBounds),
    )
    .mutation(async ({ ctx, input }) => {
      const [row] = await ctx.db
        .insert(schema.brokerageGoals)
        .values({
          name: input.name,
          targetAmount: input.targetAmount,
          targetYear: input.targetYear,
          priority: input.priority,
          notes: input.notes ?? null,
        })
        .returning();
      return row;
    }),

  updateGoal: brokerageProcedure
    .input(
      z
        .object({
          id: z.number().int(),
          name: z.string().min(1).optional(),
          targetAmount: zPositiveDecimal.optional(),
          targetYear: zYear.optional(),
          priority: z.number().int().optional(),
          isActive: z.boolean().optional(),
          notes: z.string().nullable().optional(),
        })
        .superRefine(goalBounds),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, ...updates } = input;
      await ctx.db
        .update(schema.brokerageGoals)
        .set(updates)
        .where(eq(schema.brokerageGoals.id, id));
      return { ok: true };
    }),

  deleteGoal: brokerageProcedure
    .input(z.object({ id: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db
        .delete(schema.brokerageGoals)
        .where(eq(schema.brokerageGoals.id, input.id));
      return { ok: true };
    }),

  // ══ SUMMARY (goals + API-resolved balances for brokerage page) ══

  /**
   * Active brokerage goals, the budget lines that fund a contribution account, and with a budget
   * API mapped, each snapshot account's balance from it where mapped, else the snapshot's.
   */
  computeSummary: protectedProcedure.query(async ({ ctx }) => {
    const [goals, budgetLinkRows] = await Promise.all([
      ctx.db
        .select()
        .from(schema.brokerageGoals)
        .where(eq(schema.brokerageGoals.isActive, true))
        .orderBy(
          asc(schema.brokerageGoals.targetYear),
          asc(schema.brokerageGoals.priority),
        ),
      // Budget links: which contribution accounts have a linked budget item?
      ctx.db
        .select({
          contributionAccountId: schema.budgetItems.contributionAccountId,
          performanceAccountId:
            schema.contributionAccounts.performanceAccountId,
          budgetItemName: schema.budgetItems.subcategory,
          budgetCategory: schema.budgetItems.category,
          accountType: schema.contributionAccounts.accountType,
        })
        .from(schema.budgetItems)
        .innerJoin(
          schema.contributionAccounts,
          eq(
            schema.budgetItems.contributionAccountId,
            schema.contributionAccounts.id,
          ),
        ),
    ]);

    // Resolve API balances for linked portfolio accounts
    const apiBalances: Array<{
      performanceAccountId: number;
      accountCategory: string;
      resolvedBalance: number;
      snapshotBalance: number;
      source: "api" | "snapshot";
    }> = [];

    try {
      const active = await getActiveBudgetApi(ctx.db);
      if (active !== "none") {
        const conn = await getApiConnection(ctx.db, active);
        const mappings = (conn?.accountMappings ?? []).filter(
          (m) => m.performanceAccountId != null,
        );

        if (mappings.length > 0) {
          // Get latest snapshot accounts
          const latestSnapshot = await ctx.db
            .select()
            .from(schema.portfolioSnapshots)
            .orderBy(sql`${schema.portfolioSnapshots.snapshotDate} DESC`)
            .limit(1)
            .then(firstRow);

          if (latestSnapshot) {
            const [snapshotAccounts, perfAccounts] = await Promise.all([
              getSnapshotRows(ctx.db, latestSnapshot.id),
              ctx.db.select().from(schema.performanceAccounts),
            ]);
            const perfAccountMap = new Map(perfAccounts.map((p) => [p.id, p]));

            const apiBalanceMap = await getApiAccountBalanceMap(ctx.db, active);

            // Aggregate snapshot balances by performanceAccountId
            const balanceByPerfId = new Map<number, number>();
            for (const account of snapshotAccounts) {
              if (!account.performanceAccountId) continue;
              balanceByPerfId.set(
                account.performanceAccountId,
                (balanceByPerfId.get(account.performanceAccountId) ?? 0) +
                  Number(account.amount),
              );
            }

            // Build mapping lookup by performanceAccountId
            const mappingByPerfId = new Map(
              mappings.map((m) => [m.performanceAccountId!, m]),
            );

            // Resolve each performance account's balance
            for (const [perfId, snapshotBalance] of balanceByPerfId) {
              const mapping = mappingByPerfId.get(perfId);
              const resolved = resolveAccountBalance(
                snapshotBalance,
                mapping,
                apiBalanceMap,
              );
              apiBalances.push({
                performanceAccountId: perfId,
                accountCategory:
                  perfAccountMap.get(perfId)?.accountType ?? "brokerage",
                resolvedBalance: resolved.balance,
                snapshotBalance: snapshotBalance,
                source: resolved.source,
              });
            }
          }
        }
      }
    } catch {
      // API resolution is best-effort — fall back to snapshot balances
    }

    return {
      goals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: toNumber(g.targetAmount),
        targetYear: g.targetYear,
        priority: g.priority,
        isActive: g.isActive,
        notes: g.notes,
      })),
      apiBalances,
      budgetLinks: budgetLinkRows
        .filter((r) => r.contributionAccountId != null)
        .map((r) => ({
          // The tracked account the linked contribution funds — rows match
          // on it, never on the account type (two brokerage accounts share
          // one type).
          performanceAccountId: r.performanceAccountId,
          accountType: r.accountType,
          budgetItemName: r.budgetItemName,
          budgetCategory: r.budgetCategory,
        })),
    };
  }),
});
