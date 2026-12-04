// The SimpleFIN account registry's writes from one answer: each account's
// names, last seen time and, when trusted, its balance.

import "server-only";
import { eq, sql } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { SimplefinAccount } from "@/lib/simplefin/client";
import { replacesStoredBalance } from "@/lib/pure/sync/balance-report-order";
import { toDecimalColumn } from "@/lib/utils/math";
import type { DbOrTx } from "@/lib/db";

type SimplefinAccountRow = {
  id: number;
  externalAccountId: string;
  orgName: string;
  accountName: string;
  lastBalance: number;
  /** The institution's as-of time for lastBalance; null when not reported. */
  lastBalanceDate: Date | null;
  isIncluded: boolean;
  lastSeenAt: Date;
};

/**
 * Upsert fetched accounts by externalAccountId. Updates leave `isIncluded` alone so
 * a user's toggle survives; inserts default it to true. An untrusted balance isn't
 * written: its stored row is `held` (balance and date kept), a new one waits.
 */
export async function upsertSimplefinAccounts(
  db: DbOrTx,
  response: {
    accounts: readonly SimplefinAccount[];
    accountIdsWithUntrustedBalance: readonly string[];
  },
  now: Date,
): Promise<{ written: SimplefinAccountRow[]; held: SimplefinAccountRow[] }> {
  const untrusted = new Set(response.accountIdsWithUntrustedBalance);
  // Postgres rejects an ON CONFLICT batch that hits the same row twice, so a
  // repeated account id keeps one copy, by the upsert's own rule.
  const newest = new Map<string, SimplefinAccount>();
  for (const a of response.accounts) {
    const kept = newest.get(a.id);
    if (!kept || replacesStoredBalance(a.balanceDate, kept.balanceDate))
      newest.set(a.id, a);
  }
  const deduped = [...newest.values()];
  const held = (
    await markHeldAccountsSeen(
      db,
      deduped.filter((a) => untrusted.has(a.id)),
      now,
    )
  ).map(toAccountRow);
  const trusted = deduped.filter((a) => !untrusted.has(a.id));
  if (trusted.length === 0) return { written: [], held };
  const rows = await db
    .insert(schema.simplefinAccounts)
    .values(
      trusted.map((a) => ({
        externalAccountId: a.id,
        orgName: a.orgName,
        accountName: a.name,
        lastBalance: toDecimalColumn(a.balance, "a SimpleFIN balance", 2),
        // Paired with lastBalance: null when not reported, never an older date.
        lastBalanceDate: a.balanceDate ?? null,
        lastSeenAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: schema.simplefinAccounts.externalAccountId,
      set: {
        orgName: sql`excluded.org_name`,
        accountName: sql`excluded.account_name`,
        lastBalance: newerReport("last_balance"),
        lastBalanceDate: newerReport("last_balance_date"),
        lastSeenAt: sql`excluded.last_seen_at`,
      },
    })
    .returning();
  return { written: rows.map(toAccountRow), held };
}

/**
 * The balance pair's column from the newer report: `replacesStoredBalance` in SQL. A report
 * dated before the stored one keeps the stored value; an undated report is the newer one.
 */
function newerReport(column: "last_balance" | "last_balance_date") {
  return sql.raw(
    `CASE WHEN excluded.last_balance_date < simplefin_accounts.last_balance_date THEN simplefin_accounts.${column} ELSE excluded.${column} END`,
  );
}

/** Stored accounts with an untrusted balance: names and last seen refresh, the balance pair stays. */
async function markHeldAccountsSeen(
  db: DbOrTx,
  accounts: readonly SimplefinAccount[],
  now: Date,
) {
  const f = schema.simplefinAccounts;
  const rows: (typeof f.$inferSelect)[] = [];
  for (const a of accounts) {
    rows.push(
      ...(await db
        .update(f)
        .set({ orgName: a.orgName, accountName: a.name, lastSeenAt: now })
        .where(eq(f.externalAccountId, a.id))
        .returning()),
    );
  }
  return rows;
}

// Drizzle returns decimal columns as strings — convert before any caller sums lastBalance.
function toAccountRow(
  r: typeof schema.simplefinAccounts.$inferSelect,
): SimplefinAccountRow {
  return {
    id: r.id,
    externalAccountId: r.externalAccountId,
    orgName: r.orgName,
    accountName: r.accountName,
    lastBalance: Number(r.lastBalance),
    lastBalanceDate: r.lastBalanceDate,
    isIncluded: r.isIncluded,
    lastSeenAt: r.lastSeenAt,
  };
}
