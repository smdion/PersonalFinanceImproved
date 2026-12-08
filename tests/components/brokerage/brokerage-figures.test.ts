/**
 * brokerageFigures' Today's $: deflated from the projection's as-of year
 * (the engine's year 0), never the clock's.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import { brokerageFigures } from "@/app/(dashboard)/brokerage/brokerage-figures";
import { annAndBo, engineDataFor } from "../projection-household";

afterEach(() => {
  vi.useRealTimers();
});

describe("brokerageFigures", () => {
  it("Today's $ starts at the projection's as-of year when the clock is later", () => {
    const run = engineDataFor(calculateProjection(annAndBo()));
    const asOfYear = run.result.projectionByYear[0]!.year;
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(asOfYear + 2, 5, 15) });
    const answer = {
      ...run,
      brokerageGoals: [],
      settings: { ...run.settings, annualInflation: "0.03" },
    };
    const { deflate } = brokerageFigures(
      // eslint-disable-next-line no-restricted-syntax -- an engine run's answer holds only the fields the page reads
      answer as unknown as Parameters<typeof brokerageFigures>[0],
      undefined,
      undefined,
      "real",
      null,
      undefined,
    );
    expect(deflate(10_609, asOfYear + 2)).toBeCloseTo(10_000, 6);
  });
});
