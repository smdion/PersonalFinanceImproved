// The SimpleFIN account registry's writes from one answer: each account's
// names, last seen time and, when trusted, its balance.

import "server-only";
import { eq, sql, type Column } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import type { SimplefinAccount } from "@/lib/simplefin/client";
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
  // One report per account id (the client's newestCopyPerAccount): Postgres
  // rejects an ON CONFLICT batch that hits the same row twice.
  const held = (
    await markHeldAccountsSeen(
      db,
      response.accounts.filter((a) => untrusted.has(a.id)),
      now,
    )
  ).map(toAccountRow);
  const trusted = response.accounts.filter((a) => !untrusted.has(a.id));
  if (trusted.length === 0) return { written: [], held };
  const f = schema.simplefinAccounts;
  const rows = await db
    .insert(f)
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
      target: f.externalAccountId,
      set: {
        orgName: excluded(f.orgName),
        accountName: excluded(f.accountName),
        lastBalance: newerReport(f.lastBalance),
        lastBalanceDate: newerReport(f.lastBalanceDate),
        lastSeenAt: excluded(f.lastSeenAt),
      },
    })
    .returning();
  return { written: rows.map(toAccountRow), held };
}

/** A column's value in the row the upsert proposed. */
function excluded(column: Column) {
  return sql`excluded.${sql.identifier(column.name)}`;
}

/**
 * The balance pair's column from the newer report: `replacesStoredBalance` in SQL. A report
 * dated before the stored one keeps the stored value; an undated report is the newer one.
 */
function newerReport(column: Column) {
  const storedDate = schema.simplefinAccounts.lastBalanceDate;
  return sql`CASE WHEN ${excluded(storedDate)} < ${storedDate} THEN ${column} ELSE ${excluded(column)} END`;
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
