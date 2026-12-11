/**
 * flatDeflator and toTodaysDollars: a view's flat-rate today's dollars.
 */
import { describe, it, expect } from "vitest";
import {
  flatDeflator,
  runDeflator,
  toTodaysDollars,
} from "@/lib/pure/simulation/dollars";
import { clampInflationRate } from "@/lib/pure/simulation/inflation-rate";

describe("runDeflator: from a run's first year", () => {
  it("deflates from the first year when the run has one", () => {
    const deflator = runDeflator(2025, 0.03);
    expect(deflator.baseYear).toBe(2025);
    expect(toTodaysDollars(103, 2026, deflator)).toBeCloseTo(100, 10);
  });

  it("leaves every figure as it is with no run", () => {
    for (const firstYear of [null, undefined]) {
      const deflator = runDeflator(firstYear, 0.03);
      expect(toTodaysDollars(5_000, 2090, deflator)).toBe(5_000);
    }
  });
});

describe("toTodaysDollars with a flat deflator", () => {
  const deflator = flatDeflator(2026, 0.03);

  it("divides by (1 + rate)^years after the base year", () => {
    // $10,000 in 2036 at 3%: 10,000 / 1.03^10 = 7,440.94 (hand-worked).
    expect(toTodaysDollars(10_000, 2036, deflator)).toBeCloseTo(7_440.94, 2);
    expect(toTodaysDollars(103, 2027, deflator)).toBeCloseTo(100, 10);
  });

  it("leaves the base year and earlier years as they are", () => {
    expect(toTodaysDollars(5_000, 2026, deflator)).toBe(5_000);
    expect(toTodaysDollars(5_000, 2020, deflator)).toBe(5_000);
    expect(deflator.indexOf(2026)).toBe(1);
    expect(deflator.baseYear).toBe(2026);
  });

  it("is the identity at a zero rate", () => {
    expect(toTodaysDollars(1_234.56, 2060, flatDeflator(2026, 0))).toBe(
      1_234.56,
    );
  });

  it("gives the same figure as the formula the views used before", () => {
    const old = (value: number, year: number) =>
      year - 2026 > 0 ? value / Math.pow(1 + 0.031, year - 2026) : value;
    const d = flatDeflator(2026, 0.031);
    for (const [value, year] of [
      [987_654.32, 2051],
      [-4_200, 2030],
      [0, 2090],
      [55.5, 2026],
    ] as const) {
      expect(toTodaysDollars(value, year, d)).toBe(old(value, year));
    }
  });

  it("compounds the engine's rate: a stored rate past -10%..20% is held at that bound", () => {
    expect(flatDeflator(2026, 0.3).indexOf(2027)).toBe(1.2);
    expect(flatDeflator(2026, -0.5).indexOf(2027)).toBe(0.9);
    expect(flatDeflator(2026, -0.02).indexOf(2027)).toBe(0.98);
  });
});

describe("clampInflationRate", () => {
  it("holds a rate to -10%..20%, both included, and passes the rest through", () => {
    expect(clampInflationRate(0.25)).toBe(0.2);
    expect(clampInflationRate(-0.11)).toBe(-0.1);
    expect(clampInflationRate(0.2)).toBe(0.2);
    expect(clampInflationRate(-0.1)).toBe(-0.1);
    expect(clampInflationRate(0.031)).toBe(0.031);
  });
});
