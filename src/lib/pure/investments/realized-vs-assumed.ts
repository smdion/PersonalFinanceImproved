/**
 * Each completed year's Portfolio return next to the rate projections assume
 * (the engine's lookup by the primary person's age). Both sides chain-link into
 * one annual figure, so a few big years don't dominate.
 */
import { chainReturns } from "./returns";
import {
  linkableReturn,
  returnCapitalState,
  type YearFlows,
} from "./return-capital";
import { returnRateAtAge } from "../simulation/return-rate-breakpoints";

type ReturnRateRow = { age: number; rate: number };

/** The table's rate for `age`: highest age at or below it, else the lowest. */
export function assumedRateAt(
  rates: readonly ReturnRateRow[],
  age: number,
): number | null {
  if (rates.length === 0) return null;
  const pairs = rates.map((r) => [r.age, r.rate] as const);
  // Before the first breakpoint, the first one's rate.
  return (
    returnRateAtAge(pairs, age) ??
    [...rates].sort((a, b) => a.age - b.age)[0]!.rate
  );
}

type RealizedVsAssumedYear = {
  year: number;
  /** The primary person's age that year. */
  age: number;
  realized: number;
  assumed: number;
};

export function realizedVsAssumed(
  years: readonly (YearFlows & { year: number; returnPct: number | null })[],
  primaryBirthYear: number | null,
  rates: readonly ReturnRateRow[],
  currentYear: number,
): {
  rows: RealizedVsAssumedYear[];
  /** Completed years after the first compared one that linking leaves out
   *  for their capital (linkableReturn), oldest first. */
  leftOut: number[];
  realizedAnnual: number | null;
  assumedAnnual: number | null;
} {
  const rows: RealizedVsAssumedYear[] = [];
  const completed = [...years]
    .filter((y) => y.year < currentYear)
    .sort((a, b) => a.year - b.year);
  if (primaryBirthYear !== null && rates.length > 0) {
    // Completed years with a linkable return; leading placeholder years (a
    // flat 0% entered for early years) don't start the comparison.
    const real = completed.flatMap((y) => {
      const returnPct = linkableReturn(y, y.returnPct);
      return returnPct === null ? [] : [{ year: y.year, returnPct }];
    });
    const start = real.findIndex((y) => Math.abs(y.returnPct) >= 0.001);
    for (const y of start < 0 ? [] : real.slice(start)) {
      const age = y.year - primaryBirthYear;
      const assumed = assumedRateAt(rates, age);
      if (assumed === null) continue;
      rows.push({ year: y.year, age, realized: y.returnPct, assumed });
    }
  }
  const leftOut = completed
    .filter(
      (y) =>
        rows.length > 0 &&
        y.year > rows[0]!.year &&
        returnCapitalState(y) !== "measured",
    )
    .map((y) => y.year);
  return {
    rows,
    leftOut,
    realizedAnnual: chainReturns(rows.map((r) => r.realized)).annualizedReturn,
    assumedAnnual: chainReturns(rows.map((r) => r.assumed)).annualizedReturn,
  };
}
