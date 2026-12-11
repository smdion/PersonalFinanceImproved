/** Realized vs assumed returns. Invented figures only. */
import { describe, it, expect } from "vitest";
import {
  assumedRateAt,
  realizedVsAssumed,
} from "@/lib/pure/investments/realized-vs-assumed";

const rates = [
  { age: 30, rate: 0.08 },
  { age: 40, rate: 0.07 },
  { age: 50, rate: 0.06 },
];

/** A Portfolio year: 10,000 at the start unless given, no flows unless given. */
const year = (
  y: number,
  returnPct: number | null,
  flows: { beginningBalance?: number; distributions?: number } = {},
) => ({
  year: y,
  returnPct,
  beginningBalance: flows.beginningBalance ?? 10_000,
  totalContributions: 0,
  distributions: flows.distributions ?? 0,
  fees: 0,
  rollovers: 0,
});

describe("assumedRateAt", () => {
  it("uses the highest age at or below, like the projection engine", () => {
    expect(assumedRateAt(rates, 39)).toBe(0.08);
    expect(assumedRateAt(rates, 40)).toBe(0.07);
    expect(assumedRateAt(rates, 25)).toBe(0.08); // below the table: lowest row
    expect(assumedRateAt([], 40)).toBeNull();
  });
});

describe("realizedVsAssumed", () => {
  it("pairs each completed year with the rate for the primary person's age", () => {
    const r = realizedVsAssumed(
      [
        year(2018, 0), // placeholder: doesn't start the comparison
        year(2019, 0.1),
        year(2020, 0.2),
        year(2021, 0.05), // current year: left out
      ],
      1981, // 38 in 2019, 39 in 2020
      rates,
      2021,
    );
    expect(r.rows).toEqual([
      { year: 2019, age: 38, realized: 0.1, assumed: 0.08 },
      { year: 2020, age: 39, realized: 0.2, assumed: 0.08 },
    ]);
    expect(r.realizedAnnual).toBeCloseTo(Math.sqrt(1.1 * 1.2) - 1, 6);
    expect(r.assumedAnnual).toBeCloseTo(0.08, 6);
    expect(r.leftOut).toEqual([]);
  });

  it("leaves a year on capital below zero out of both chains, and names it", () => {
    // 2020: 1,000 at the start, 5,000 out: capital 1,000 − 2,500 < 0.
    const r = realizedVsAssumed(
      [
        year(2019, 0.1),
        year(2020, -4_000 / 1_500, {
          beginningBalance: 1_000,
          distributions: 5_000,
        }),
        year(2021, 0.2),
      ],
      1981,
      rates,
      2022,
    );
    expect(r.rows.map((row) => row.year)).toEqual([2019, 2021]);
    expect(r.leftOut).toEqual([2020]);
    expect(r.realizedAnnual).toBeCloseTo(Math.sqrt(1.1 * 1.2) - 1, 6);
    // 38 in 2019 (8%), 40 in 2021 (7%).
    expect(r.assumedAnnual).toBeCloseTo(Math.sqrt(1.08 * 1.07) - 1, 6);
  });

  it("is empty without people or a rate table", () => {
    expect(
      realizedVsAssumed([year(2019, 0.1)], null, rates, 2021).rows,
    ).toEqual([]);
  });
});
