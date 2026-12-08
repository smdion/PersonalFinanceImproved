/**
 * PH14: market closes stay off the request path. A page read of Current
 * Balances uses the stored closes only (the previous value); the background
 * refresh asks Tiingo for what's missing, stores it, and backs off a ticker
 * Tiingo doesn't know, never a younger fund. Invented accounts,
 * fund and prices; Tiingo is a stubbed fetch, never the real service.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createTestCallerFor, seedPerson } from "./setup";
import * as sqlite from "@/lib/db/schema-sqlite";
import { loadCurrentBalances } from "@/server/services/investments/current-balances";
import { refreshMarketCloses } from "@/server/services/investments/market-close-refresh";
import { getDailyMarketCloses } from "@/server/services/investments/market-prices";
import { investmentsRouter } from "@/server/routers/investments";
import { tiingoPrice } from "../fixtures/tiingo";

const createTestCaller = createTestCallerFor({
  investments: investmentsRouter,
});

const apiKey = vi.hoisted(() => ({ value: "example-key" as string | null }));
vi.mock("@/lib/tiingo/connection", () => ({
  getTiingoApiKey: async () => apiKey.value,
}));

const CLOSES: [string, number][] = [
  ["2026-10-26", 99],
  ["2026-10-27", 100],
  ["2026-10-28", 101],
  ["2026-10-29", 102],
  ["2026-10-30", 103],
];
/** The newest close Tiingo has posted. */
const TODAY_CLOSE = { value: "2026-10-30" };
const tiingoCalls = vi.fn((url: string) => {
  if (url.includes("/EXGONE/"))
    return Promise.resolve(new Response("Not found", { status: 404 }));
  // A fund listed Oct 28: Tiingo has nothing earlier, whatever is asked.
  const young: [string, number][] = [
    ["2026-10-28", 50],
    ["2026-10-29", 51],
    ["2026-10-30", 52],
    ["2026-11-02", 53],
  ];
  const asked = (url.match(/startDate=([\d-]+)/) ?? [])[1] ?? "";
  const rows = url.includes("/EXNEW/")
    ? young
        .filter(([d]) => d >= asked && d <= TODAY_CLOSE.value)
        .map(([d, c]) =>
          tiingoPrice({ date: `${d}T00:00:00.000Z`, close: c, adjClose: c }),
        )
    : url.includes("/EXFND/")
      ? CLOSES.map(([d, c]) =>
          tiingoPrice({ date: `${d}T00:00:00.000Z`, close: c, adjClose: c }),
        )
      : [];
  return Promise.resolve(new Response(JSON.stringify(rows)));
});
vi.stubGlobal("fetch", tiingoCalls);

/** Monday 1 pm Eastern: the latest close is Friday's (Oct 30). */
const TODAY = new Date("2026-11-02T18:00:00.000Z");
/** Past the page read's 5 s sharing, so each read computes afresh. */
const later = (s: number) => new Date(TODAY.getTime() + s * 1000);

describe("market closes off the request path (PH14)", () => {
  let ctx: Awaited<ReturnType<typeof createTestCaller>>;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
    ctx = await createTestCaller();
    const db = ctx.db;
    const owner = await seedPerson(db, "Example Person", "1980-01-01");
    const account = db
      .insert(sqlite.performanceAccounts)
      .values({
        institution: "Example Brokerage",
        accountType: "ira",
        accountLabel: "Example IRA",
        ownershipType: "individual",
        ownerPersonId: owner,
        parentCategory: "Retirement",
      })
      .returning()
      .get().id;
    const feed = db
      .insert(sqlite.simplefinAccounts)
      .values({
        externalAccountId: "sf-example",
        orgName: "Example Brokerage",
        accountName: "sf-example",
        lastBalance: "900",
        lastBalanceDate: new Date("2026-10-30T01:00:00Z"),
        linkedPerformanceAccountId: account,
      })
      .returning()
      .get().id;
    const fund = db
      .insert(sqlite.securities)
      .values({ ticker: "EXFND", name: "Example Fund", kind: "etf" })
      .returning()
      .get().id;
    // 9 shares worth 900: the Oct 27 close of 100 proves the report's day.
    db.insert(sqlite.holdingObservations)
      .values({
        simplefinAccountId: feed,
        securityId: fund,
        asOf: "2026-10-29",
        balanceDate: new Date("2026-10-30T01:00:00Z"),
        shares: "9",
        reportedMarketValue: "900",
        source: "simplefin",
      })
      .run();
  });
  afterAll(() => {
    ctx.cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("a page read with nothing stored makes no Tiingo call", async () => {
    const r = await ctx.caller.investments.getCurrentBalances();
    expect(tiingoCalls).not.toHaveBeenCalled();
    expect(r.feeds[0]!.basis).not.toBe("proven");
  });

  it("the refresh does nothing without a Tiingo key", async () => {
    apiKey.value = null;
    await refreshMarketCloses(ctx.rawDb, later(10));
    apiKey.value = "example-key";
    expect(tiingoCalls).not.toHaveBeenCalled();
  });

  it("the refresh stores the missing closes", async () => {
    vi.setSystemTime(later(20));
    await refreshMarketCloses(ctx.rawDb, new Date());
    expect(tiingoCalls).toHaveBeenCalledTimes(1);
    const stored = ctx.db.select().from(sqlite.marketCloses).all();
    expect(stored.map((r) => [r.date, Number(r.close)])).toEqual(CLOSES);
  });

  it("the next page read uses the stored closes, still with no Tiingo call", async () => {
    tiingoCalls.mockClear();
    vi.setSystemTime(later(30));
    const r = await loadCurrentBalances(ctx.rawDb, new Date());
    expect(tiingoCalls).not.toHaveBeenCalled();
    expect(r.feeds[0]).toMatchObject({
      dataDay: "2026-10-27",
      basis: "proven",
    });
    expect(r.target).toBe("2026-10-30");
  });

  it("a ticker Tiingo doesn't know is asked again after a day, not every refresh", async () => {
    tiingoCalls.mockClear();
    const ask = async (afterSeconds: number) => {
      vi.setSystemTime(later(afterSeconds));
      return getDailyMarketCloses(
        ctx.rawDb,
        "EXGONE",
        "2026-10-20",
        "2026-10-30",
      );
    };
    expect(await ask(100)).toBeNull();
    expect(await ask(100 + 31 * 60)).toBeNull();
    expect(await ask(100 + 23 * 3600)).toBeNull();
    expect(tiingoCalls).toHaveBeenCalledTimes(1);
    await ask(100 + 24 * 3600 + 1);
    expect(tiingoCalls).toHaveBeenCalledTimes(2);
  });

  it("a fund younger than the window still gets its next close on the next refresh", async () => {
    tiingoCalls.mockClear();
    vi.setSystemTime(later(200));
    await getDailyMarketCloses(ctx.rawDb, "EXNEW", "2026-10-20", "2026-10-30");
    // Monday's close posts; the next refresh asks only from the last stored.
    TODAY_CLOSE.value = "2026-11-02";
    vi.setSystemTime(later(200 + 31 * 60));
    const series = await getDailyMarketCloses(
      ctx.rawDb,
      "EXNEW",
      "2026-10-20",
      "2026-11-02",
    );
    expect(tiingoCalls).toHaveBeenCalledTimes(2);
    expect(tiingoCalls.mock.calls[1]![0]).toContain("startDate=2026-10-30");
    expect([...series!.keys()]).toEqual([
      "2026-10-28",
      "2026-10-29",
      "2026-10-30",
      "2026-11-02",
    ]);
  });
});
