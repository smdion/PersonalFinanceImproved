/** Benchmark month-end prices: fetched only by the refresh, read from memory. */
import "../routers/setup-mocks";
import { describe, expect, it, vi } from "vitest";
import {
  readBenchmarkMonthlyPrices,
  refreshBenchmarkMonthlyPrices,
} from "@/server/services/investments/market-prices";
import { tiingoPrice } from "../fixtures/tiingo";

const mockFetch = vi.fn((url: string) => {
  const bad = url.includes("/EXBAD/");
  const body = bad
    ? [tiingoPrice({ close: "301.25", adjClose: null })]
    : ["2024-11", "2024-12", "2025-11", "2025-12"].map((m) =>
        tiingoPrice({ date: `${m}-28T00:00:00.000Z`, adjClose: 1 }),
      );
  return Promise.resolve(new Response(JSON.stringify(body)));
});
vi.stubGlobal("fetch", mockFetch);

describe("benchmark month-end prices", () => {
  it("a bad ticker among good ones leaves only its prices unknown", async () => {
    await refreshBenchmarkMonthlyPrices(
      "key",
      new Map([
        ["EXBAD", 2025],
        ["EXGOOD", 2025],
      ]),
    );
    expect(readBenchmarkMonthlyPrices("EXBAD", 2025)).toBeNull();
    expect(readBenchmarkMonthlyPrices("EXGOOD", 2025)?.size).toBe(4);
  });

  it("a later year reads only the months from its previous November", () => {
    expect([...readBenchmarkMonthlyPrices("EXGOOD", 2026)!.keys()]).toEqual([
      "2025-11",
      "2025-12",
    ]);
  });

  it("a ticker or year a page found missing is fetched by the next refresh", async () => {
    mockFetch.mockClear();
    expect(readBenchmarkMonthlyPrices("EXWANT", 2025)).toBeNull();
    expect(readBenchmarkMonthlyPrices("EXGOOD", 2024)).toBeNull();
    await refreshBenchmarkMonthlyPrices("key", new Map());
    // EXBAD too: the first case's read found it missing.
    const asked = mockFetch.mock.calls.map(([u]) => u).sort();
    expect(asked).toHaveLength(3);
    expect(asked[0]).toContain("/EXBAD/prices?startDate=2024-11-01");
    expect(asked[1]).toContain("/EXGOOD/prices?startDate=2023-11-01");
    expect(asked[2]).toContain("/EXWANT/prices?startDate=2024-11-01");
    expect(readBenchmarkMonthlyPrices("EXWANT", 2025)?.size).toBe(4);
    expect(readBenchmarkMonthlyPrices("EXGOOD", 2024)?.size).toBe(4);
  });
});
