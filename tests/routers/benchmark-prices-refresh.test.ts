/**
 * Benchmarks reads month-end prices the background refresh fetched, never
 * Tiingo while the page loads. Invented account, balances and prices;
 * Tiingo is a stubbed fetch, never the real service.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createTestCallerFor, seedPerformanceAccount } from "./setup";
import * as sqlite from "@/lib/db/schema-sqlite";
import { BENCHMARKS, BUCKET_INDEX_PROXIES } from "@/lib/config/benchmarks";
import { refreshMarketCloses } from "@/server/services/investments/market-close-refresh";
import { investmentsRouter } from "@/server/routers/investments";
import { tiingoPrice } from "../fixtures/tiingo";

const createTestCaller = createTestCallerFor({
  investments: investmentsRouter,
});

vi.mock("@/lib/tiingo/connection", () => ({
  getTiingoApiKey: async () => "example-key",
  getTiingoConnection: async () => ({ service: "tiingo" }),
}));

/** Every month-end from the start asked to Dec 2025, up 1% a month from 100 at Nov 2023. */
const tiingoCalls = vi.fn((url: string) => {
  const asked = (url.match(/startDate=(\d{4})-(\d{2})/) ?? []).slice(1);
  const rows = [];
  for (let m = 0; m < 26; m++) {
    const month = new Date(Date.UTC(2023, 10 + m, 28));
    const key = month.toISOString().slice(0, 7);
    if (key < `${asked[0]}-${asked[1]}`) continue;
    rows.push(
      tiingoPrice({
        date: `${key}-28T00:00:00.000Z`,
        adjClose: 100 * 1.01 ** m,
      }),
    );
  }
  return Promise.resolve(new Response(JSON.stringify(rows)));
});
vi.stubGlobal("fetch", tiingoCalls);

const TODAY = new Date("2026-01-15T18:00:00.000Z");
const tickers = new Set([
  ...BENCHMARKS.flatMap((b) => (b.ticker ? [b.ticker] : [])),
  ...Object.values(BUCKET_INDEX_PROXIES).flatMap((p) => (p ? [p.ticker] : [])),
]);

describe("Benchmarks reads prices the refresh fetched", () => {
  let ctx: Awaited<ReturnType<typeof createTestCaller>>;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
    ctx = await createTestCaller();
    const account = seedPerformanceAccount(ctx.db, { accountType: "ira" });
    for (const [year, begin, gain] of [
      [2024, 10000, 800],
      [2025, 10800, 1300],
    ] as const)
      ctx.db
        .insert(sqlite.accountPerformance)
        .values({
          year,
          institution: "Example Bank",
          accountLabel: "Example IRA",
          performanceAccountId: account,
          beginningBalance: String(begin),
          totalContributions: "0",
          yearlyGainLoss: String(gain),
          endingBalance: String(begin + gain),
          parentCategory: "Retirement",
        } as typeof sqlite.accountPerformance.$inferInsert)
        .run();
  });
  afterAll(() => {
    ctx.cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a read before the refresh makes no Tiingo call", async () => {
    const r = await ctx.caller.investments.computeComparison({});
    expect(tiingoCalls).not.toHaveBeenCalled();
    expect(r.benchmarks.some((b) => b.available)).toBe(false);
    // Connected: the prices are only not fetched yet.
    expect(r.pricesConnected).toBe(true);
  });

  it("the refresh fetches each benchmark and proxy once, from the first Performance year", async () => {
    await refreshMarketCloses(ctx.rawDb, new Date());
    const urls = tiingoCalls.mock.calls.map(([u]) => u);
    expect(urls).toHaveLength(tickers.size);
    for (const u of urls) {
      expect(u).toContain("startDate=2023-11-01");
      expect(u).toContain("resampleFreq=monthly");
    }
  });

  it("the next read prices each benchmark from that series, with no Tiingo call", async () => {
    tiingoCalls.mockClear();
    const r = await ctx.caller.investments.computeComparison({
      fromYear: 2025,
    });
    expect(tiingoCalls).not.toHaveBeenCalled();
    const sp500 = r.benchmarks.find((b) => b.key === "sp500")!;
    expect(sp500.available).toBe(true);
    expect(sp500.years.map((y) => y.year)).toEqual([2025]);
    expect(sp500.years[0]!.end).toBeCloseTo(10800 * 1.01 ** 12, 0);
  });

  it("a series is fetched again only once it is 12 h old", async () => {
    tiingoCalls.mockClear();
    vi.setSystemTime(new Date(TODAY.getTime() + 11 * 3600 * 1000));
    await refreshMarketCloses(ctx.rawDb, new Date());
    expect(tiingoCalls).not.toHaveBeenCalled();
    vi.setSystemTime(new Date(TODAY.getTime() + 12 * 3600 * 1000 + 1000));
    await refreshMarketCloses(ctx.rawDb, new Date());
    expect(tiingoCalls).toHaveBeenCalledTimes(tickers.size);
  });
});
