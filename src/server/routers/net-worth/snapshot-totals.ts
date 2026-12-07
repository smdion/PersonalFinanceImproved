import { loadTrackedAccountNames } from "@/server/data/account-names";
import { asc, sql } from "drizzle-orm";
import { protectedProcedure } from "../../trpc";
import * as schema from "@/lib/db/schema";
import { moneySum } from "@/lib/db/compat";
import { toNumber } from "@/lib/utils/numbers";

export const snapshotTotalProcedures = {
  /**
   * Lightweight snapshot totals for the portfolio chart — (date, total)
   * pairs, plus each snapshot's amount per tracked account (for the
   * stacked by-account view; rows tied to no account are "Other").
   */
  listSnapshotTotals: protectedProcedure.query(async ({ ctx }) => {
    const rows = await ctx.db
      .select({
        snapshotDate: schema.portfolioSnapshots.snapshotDate,
        snapshotId: schema.portfolioSnapshots.id,
      })
      .from(schema.portfolioSnapshots)
      .orderBy(asc(schema.portfolioSnapshots.snapshotDate));

    if (rows.length === 0) return [];

    // Batch sum accounts per snapshot
    const totals = await ctx.db
      .select({
        snapshotId: schema.portfolioAccounts.snapshotId,
        total: moneySum(schema.portfolioAccounts.amount),
      })
      .from(schema.portfolioAccounts)
      .groupBy(schema.portfolioAccounts.snapshotId);

    const totalMap = new Map(
      totals.map((t) => [t.snapshotId, toNumber(t.total)]),
    );
    const [perAccount, names] = await Promise.all([
      ctx.db
        .select({
          snapshotId: schema.portfolioAccounts.snapshotId,
          performanceAccountId: schema.portfolioAccounts.performanceAccountId,
          amount: moneySum(schema.portfolioAccounts.amount),
        })
        .from(schema.portfolioAccounts)
        .groupBy(
          schema.portfolioAccounts.snapshotId,
          schema.portfolioAccounts.performanceAccountId,
        )
        .orderBy(
          sql`${schema.portfolioAccounts.performanceAccountId} asc nulls first`,
        ),
      loadTrackedAccountNames(ctx.db),
    ]);
    const bySnapshot = new Map<
      number,
      { key: string; label: string; amount: number }[]
    >();
    for (const r of perAccount) {
      const list = bySnapshot.get(r.snapshotId) ?? [];
      const id = r.performanceAccountId;
      list.push({
        key: id === null ? "other" : String(id),
        label: (id !== null && names.get(id)) || "Other",
        amount: toNumber(r.amount),
      });
      bySnapshot.set(r.snapshotId, list);
    }

    return rows.map((r) => ({
      id: r.snapshotId,
      date: r.snapshotDate,
      total: totalMap.get(r.snapshotId) ?? 0,
      byAccount: bySnapshot.get(r.snapshotId) ?? [],
    }));
  }),
};
