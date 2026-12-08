/**
 * Market closes off the request path: a page reads only the stored closes (the previous value),
 * and this background refresh asks Tiingo for the missing ones. It runs after a SimpleFIN sync
 * or a Tiingo key is saved, and every half hour (instrumentation.node.ts).
 */
import "server-only";
import { log } from "@/lib/logger";
import { getTiingoApiKey } from "@/lib/tiingo/connection";
import { computeCurrentBalances } from "@/server/services/investments/current-balances";
import { getDailyMarketCloses } from "@/server/services/investments/market-prices";
import type { Db } from "@/lib/db";

/** Stores the closes Current Balances reads, for every fund it holds. Never throws. */
export async function refreshMarketCloses(db: Db, asOf: Date): Promise<void> {
  try {
    if (!(await getTiingoApiKey(db))) return;
    await computeCurrentBalances(db, asOf, getDailyMarketCloses);
  } catch (err) {
    log("warn", "market_close_refresh_failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
