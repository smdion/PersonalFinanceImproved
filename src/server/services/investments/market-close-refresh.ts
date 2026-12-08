/**
 * Market prices off the request path: pages read stored closes and fetched benchmark prices
 * (the previous value); this refresh asks Tiingo for the missing ones. It runs after a SimpleFIN
 * sync or a Tiingo key is saved, and every half hour (instrumentation.node.ts).
 */
import "server-only";
import { min } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import {
  BENCHMARKS,
  BUCKET_INDEX_PROXIES,
  resolveBenchmark,
} from "@/lib/config/benchmarks";
import { log } from "@/lib/logger";
import { getTiingoApiKey } from "@/lib/tiingo/connection";
import { valuationDateFor } from "@/lib/pure/investments/market-calendar";
import { addDays } from "@/lib/utils/date";
import { loadLatestHoldings } from "@/server/data/investments";
import { householdRetirementYear } from "@/server/services/profiles/retirement-year";
import { computeCurrentBalances } from "@/server/services/investments/current-balances";
import {
  getDailyMarketCloses,
  refreshBenchmarkMonthlyPrices,
} from "@/server/services/investments/market-prices";
import type { Db } from "@/lib/db";

/** Days of closes Holdings needs stored: its newest close, past a long weekend. */
const HOLDINGS_WINDOW_DAYS = 10;

/** Each benchmark and bucket proxy Benchmarks prices, from the first Performance year. */
async function benchmarkTickers(db: Db, asOf: Date) {
  const [first] = await db
    .select({ year: min(schema.accountPerformance.year) })
    .from(schema.accountPerformance);
  const fromYear = first?.year;
  if (fromYear == null) return new Map<string, number>();
  const retirementYear = await householdRetirementYear(db, asOf);
  return new Map(
    [
      ...BENCHMARKS.map((b) => resolveBenchmark(b, retirementYear)?.ticker),
      ...Object.values(BUCKET_INDEX_PROXIES).map((p) => p?.ticker),
    ].flatMap((t) => (t ? [[t, fromYear] as const] : [])),
  );
}

/** Stores the closes Current Balances and Holdings read, for every fund held, and fetches
 *  the benchmark prices Benchmarks reads. Never throws. */
export async function refreshMarketCloses(db: Db, asOf: Date): Promise<void> {
  try {
    const apiKey = await getTiingoApiKey(db);
    if (!apiKey) return;
    await refreshBenchmarkMonthlyPrices(
      apiKey,
      await benchmarkTickers(db, asOf),
    );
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
