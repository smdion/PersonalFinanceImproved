/**
 * Tiingo market prices, fetched only by the background refresh: month-end total-return series
 * for benchmarks, kept in memory for 12 h, and daily closes, stored. Pages read them.
 */
import "server-only";
import { and, asc, eq, gte, inArray, max } from "drizzle-orm";
import * as schema from "@/lib/db/schema";
import { excluded } from "@/lib/db/compat";
import {
  getDailyCloses,
  getMonthlyPrices,
  tiingoBlockedUntil,
} from "@/lib/tiingo/client";
import { getTiingoApiKey } from "@/lib/tiingo/connection";
import { BudgetApiError } from "@/lib/budget-api/errors";
import { log } from "@/lib/logger";
import type { DailyClose } from "@/lib/pure/accounts/current-balances";
import { totalReturnSeries } from "@/lib/pure/investments/total-return";
import { addDays } from "@/lib/utils/date";
import type { Db } from "@/lib/db";

const TTL_MS = 12 * 60 * 60 * 1000;
/** Each benchmark ticker's "YYYY-MM" → adjusted close, from `fromYear - 1`'s November. */
const monthly = new Map<
  string,
  { at: number; fromYear: number; prices: Map<string, number> }
>();
/** The first year each ticker a page found missing needs: the next refresh fetches it. */
const wantedMonthly = new Map<string, number>();

/** A benchmark's month-end prices from `fromYear - 1`'s November, as the refresh fetched them; null until then. */
export function readBenchmarkMonthlyPrices(
  ticker: string,
  fromYear: number,
): Map<string, number> | null {
  const hit = monthly.get(ticker);
  if (!hit || hit.fromYear > fromYear) {
    const wanted = Math.min(fromYear, wantedMonthly.get(ticker) ?? fromYear);
    wantedMonthly.set(ticker, wanted);
    return null;
  }
  const first = `${fromYear - 1}-11`;
  return new Map([...hit.prices].filter(([month]) => month >= first));
}

/**
 * Fetches each benchmark series in `want` (ticker → first year) or a page found missing, when
 * it is missing, starts too late or is 12 h old. Tiingo's adjusted close doesn't depend on the
 * start asked, so a longer series holds the same prices. For the background refresh only.
 */
export async function refreshBenchmarkMonthlyPrices(
  apiKey: string,
  want: ReadonlyMap<string, number>,
): Promise<void> {
  const all = new Map(want);
  for (const [t, y] of wantedMonthly) all.set(t, Math.min(y, all.get(t) ?? y));
  await Promise.all(
    [...all].map(async ([ticker, year]) => {
      const hit = monthly.get(ticker);
      if (hit && hit.fromYear <= year && Date.now() - hit.at < TTL_MS) return;
      if (tiingoBlockedUntil()) return;
      const fromYear = Math.min(year, hit?.fromYear ?? year);
      try {
        const rows = await getMonthlyPrices(
          apiKey,
          ticker,
          `${fromYear - 1}-11-01`,
        );
        const prices = new Map(
          rows.map((r) => [r.date.slice(0, 7), r.adjClose]),
        );
        monthly.set(ticker, { at: Date.now(), fromYear, prices });
        if ((wantedMonthly.get(ticker) ?? fromYear) >= fromYear)
          wantedMonthly.delete(ticker);
      } catch (err) {
        log("warn", "benchmark_prices_failed", {
          ticker,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }),
  );
}

/** Each ticker's newest stored close, as quoted (what a share is worth that day); a ticker with none is absent. */
export async function readLatestMarketCloses(
  db: Db,
  tickers: readonly string[],
): Promise<Map<string, { date: string; close: number }>> {
  if (tickers.length === 0) return new Map();
  const t = schema.marketCloses;
  const newest = db
    .select({ ticker: t.ticker, date: max(t.date).as("newest_date") })
    .from(t)
    .where(inArray(t.ticker, [...tickers]))
    .groupBy(t.ticker)
    .as("newest");
  const rows = await db
    .select({ ticker: t.ticker, date: t.date, close: t.close })
    .from(t)
    .innerJoin(
      newest,
      and(eq(t.ticker, newest.ticker), eq(t.date, newest.date)),
    );
  return new Map(
    rows.map((r) => [r.ticker, { date: r.date, close: Number(r.close) }]),
  );
}

/** A ticker missing the latest close is asked again at most this often:
 *  fund prices post hours after the 4 pm close, and the free plan allows
 *  50 requests an hour for every fund held. */
const DAILY_RETRY_MS = 30 * 60 * 1000;
/** Weekend plus a holiday: a stored series starting this far after `from`
 *  is missing its start. */
const MAX_MARKET_GAP_DAYS = 4;
type DailySeries = Map<string, DailyClose>;
/** When each ticker may be asked again. */
const nextAsk = new Map<string, number>();
/** A younger fund's day Tiingo was asked from and had no earlier close:
 *  from then on, its start is as complete as Tiingo has it. */
const answeredFrom = new Map<string, string>();
const inFlight = new Map<string, Promise<DailySeries | null>>();

/** Day → stored close from `from` on, as a total-return series; null when none is stored. */
export async function readDailyMarketCloses(
  db: Db,
  ticker: string,
  from: string,
): Promise<DailySeries | null> {
  const stored = await storedCloses(db, ticker, from);
  return stored.length > 0 ? totalReturnSeries(stored) : null;
}

/**
 * readDailyMarketCloses, after asking Tiingo only for what's missing, at most every half hour
 * per ticker. For the background refresh only. `latest` is the valuation date: the close it
 * expects stored.
 */
export async function getDailyMarketCloses(
  db: Db,
  ticker: string,
  from: string,
  latest: string,
): Promise<DailySeries | null> {
  const key = `${ticker}:${from}`;
  const running = inFlight.get(key);
  if (running) return running;
  const work = loadDailyCloses(db, ticker, from, latest).finally(() =>
    inFlight.delete(key),
  );
  inFlight.set(key, work);
  return work;
}

async function storedCloses(db: Db, ticker: string, from: string) {
  const t = schema.marketCloses;
  const rows = await db
    .select()
    .from(t)
    .where(and(eq(t.ticker, ticker), gte(t.date, from)))
    .orderBy(asc(t.date));
  return rows.map((r) => ({
    date: r.date,
    close: Number(r.close),
    divCash: Number(r.divCash),
    splitFactor: Number(r.splitFactor),
  }));
}

async function loadDailyCloses(
  db: Db,
  ticker: string,
  from: string,
  latest: string,
): Promise<DailySeries | null> {
  const stored = await storedCloses(db, ticker, from);
  const startMissing = (rows: typeof stored) =>
    rows.length === 0 || rows[0]!.date > addDays(from, MAX_MARKET_GAP_DAYS);
  const knownFrom = answeredFrom.get(ticker);
  const missingStart =
    startMissing(stored) && !(knownFrom !== undefined && knownFrom <= from);
  const missingLatest = stored.length > 0 && stored.at(-1)!.date < latest;
  const now = Date.now();
  const result = () => (stored.length > 0 ? totalReturnSeries(stored) : null);
  if (!missingStart && !missingLatest) return result();
  if (now < (nextAsk.get(ticker) ?? 0)) return result();
  const apiKey = await getTiingoApiKey(db);
  if (!apiKey || tiingoBlockedUntil()) return result();
  nextAsk.set(ticker, now + DAILY_RETRY_MS);
  try {
    const fetched = await getDailyCloses(
      apiKey,
      ticker,
      missingStart ? from : stored.at(-1)!.date,
    );
    if (fetched.length > 0) {
      const t = schema.marketCloses;
      await db
        .insert(t)
        .values(
          fetched.map((r) => ({
            ticker,
            date: r.date,
            close: String(r.close),
            divCash: String(r.divCash),
            splitFactor: String(r.splitFactor),
          })),
        )
        .onConflictDoUpdate({
          target: [t.ticker, t.date],
          set: {
            close: excluded(t.close),
            divCash: excluded(t.divCash),
            splitFactor: excluded(t.splitFactor),
            fetchedAt: excluded(t.fetchedAt),
          },
        });
    }
    const merged = await storedCloses(db, ticker, from);
    // Nothing at all: Tiingo has no prices for it yet, so not asked again today.
    if (merged.length === 0) nextAsk.set(ticker, now + SETTLED_RETRY_MS);
    else if (missingStart && startMissing(merged))
      answeredFrom.set(ticker, from);
    return merged.length > 0 ? totalReturnSeries(merged) : null;
  } catch (err) {
    log("warn", "daily_closes_failed", {
      ticker,
      error: err instanceof Error ? err.message : String(err),
    });
    const blip = !(err instanceof BudgetApiError) || err.isRetryable;
    nextAsk.set(ticker, now + (blip ? FAILURE_RETRY_MS : SETTLED_RETRY_MS));
    return result();
  }
}

/** A failed fetch that's likely a blip is tried again after this long. */
const FAILURE_RETRY_MS = 15 * 60 * 1000;
/** An answer that won't change soon (an unknown ticker, no prices yet) is
 *  asked again after a day. */
const SETTLED_RETRY_MS = 24 * 60 * 60 * 1000;
