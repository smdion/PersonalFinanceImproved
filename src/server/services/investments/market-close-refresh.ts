/**
 * Market closes off the request path: a page reads only the stored closes (the previous value),
 * and this background refresh asks Tiingo for the missing ones. It runs after a SimpleFIN sync
 * or a Tiingo key is saved, and every half hour (instrumentation.node.ts).
 */
import "server-only";
import { log } from "@/lib/logger";
import { getTiingoApiKey } from "@/lib/tiingo/connection";
import { valuationDateFor } from "@/lib/pure/investments/market-calendar";
import { addDays } from "@/lib/utils/date";
import { loadLatestHoldings } from "@/server/data/investments";
import { computeCurrentBalances } from "@/server/services/investments/current-balances";
import { getDailyMarketCloses } from "@/server/services/investments/market-prices";
import type { Db } from "@/lib/db";

/** Days of closes Holdings needs stored: its newest close, past a long weekend. */
const HOLDINGS_WINDOW_DAYS = 10;

/** Stores the closes Current Balances and Holdings read, for every fund held. Never throws. */
export async function refreshMarketCloses(db: Db, asOf: Date): Promise<void> {
  try {
    if (!(await getTiingoApiKey(db))) return;
    await computeCurrentBalances(db, asOf, getDailyMarketCloses);
    // Holdings prices every held fund, cash-like ones included.
    const today = valuationDateFor(asOf);
    const from = addDays(today, -HOLDINGS_WINDOW_DAYS);
    const held = (await loadLatestHoldings(db)).flatMap((h) =>
      h.ticker ? [h.ticker] : [],
    );
    await Promise.all(
      [...new Set(held)].map((t) => getDailyMarketCloses(db, t, from, today)),
    );
  } catch (err) {
    log("warn", "market_close_refresh_failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
