/**
 * Tests for the mix's median rate in random.ts: the fixed-return line's and
 * the holdings' compounding rate (SIM-18).
 * Covers: portfolioMedianRate, resolveCorrelationPairs, correlationTable.
 */
import { describe, it, expect } from "vitest";
import {
  blendedReturnStats,
  buildCorrelationMatrix,
  geometricMean,
  portfolioMedianRate,
} from "@/lib/pure/simulation/random";
import {
  correlationTable,
  resolveCorrelationPairs,
} from "@/lib/pure/simulation/correlation-pairs";

const equityClass = { id: 1, name: "Equity", meanReturn: 0.1, stdDev: 0.18 };
const bondClass = { id: 2, name: "Bonds", meanReturn: 0.04, stdDev: 0.06 };
const assetClasses = [equityClass, bondClass];
const uncorrelated = buildCorrelationMatrix(assetClasses, []);

describe("portfolioMedianRate", () => {
  it("is the geometric mean of the blend's exact mean and deviation", () => {
    const mix = { 1: 0.6, 2: 0.4 };
    const stats = blendedReturnStats(
      assetClasses,
      uncorrelated,
      [{ age: 0, allocations: mix }],
      65,
    )!;
    expect(portfolioMedianRate(assetClasses, uncorrelated, mix)).toBeCloseTo(
      geometricMean(stats.expectedReturn, stats.volatility),
      12,
    );
  });

  it("is above Σ w·G for a diversified mix: diversification lowers the drag", () => {
    const sumOfGeometric =
      0.6 * geometricMean(0.1, 0.18) + 0.4 * geometricMean(0.04, 0.06);
    expect(
      portfolioMedianRate(assetClasses, uncorrelated, { 1: 0.6, 2: 0.4 }),
    ).toBeGreaterThan(sumOfGeometric);
  });

  it("is one class's own geometric mean at 100% in it", () => {
    expect(
      portfolioMedianRate(assetClasses, uncorrelated, { 1: 1, 2: 0 }),
    ).toBeCloseTo(geometricMean(0.1, 0.18), 12);
  });
});

describe("buildCorrelationMatrix", () => {
  it("keeps the diagonal at 1 when a row pairs a class with itself", () => {
    const matrix = buildCorrelationMatrix(assetClasses, [
      { classAId: 1, classBId: 1, correlation: 0.5 },
      { classAId: 2, classBId: 2, correlation: -1 },
    ]);
    expect(matrix).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });
});

describe("resolveCorrelationPairs", () => {
  const pair = (classAId: number, classBId: number, correlation: number) => ({
    classAId,
    classBId,
    correlation,
  });

  it("a self-pair leaves the diagonal at 1 and is named, not counted", () => {
    const rows = [pair(1, 1, 0.5), pair(1, 2, 0.3)];
    const r = resolveCorrelationPairs(assetClasses, rows);
    expect(r.pairs).toEqual([pair(1, 2, 0.3)]);
    expect(r.selfPairs).toEqual([1]);
    expect(buildCorrelationMatrix(assetClasses, rows)).toEqual([
      [1, 0.3],
      [0.3, 1],
    ]);
  });

  it("A-B and B-A with the same value are one pair", () => {
    const r = resolveCorrelationPairs(assetClasses, [
      pair(1, 2, 0.3),
      pair(2, 1, 0.3),
    ]);
    expect(r.pairs).toHaveLength(1);
    expect(r.conflicts).toEqual([]);
  });

  it("A-B and B-A that disagree: the later row wins and the pair is named", () => {
    const rows = [pair(1, 2, 0.3), pair(2, 1, -0.2)];
    const r = resolveCorrelationPairs(assetClasses, rows);
    expect(r.pairs).toEqual([pair(2, 1, -0.2)]);
    expect(r.conflicts).toEqual([[1, 2]]);
    expect(buildCorrelationMatrix(assetClasses, rows)[0]![1]).toBe(-0.2);
  });

  it("a pair naming a class that isn't in the list is ignored", () => {
    const r = resolveCorrelationPairs(assetClasses, [pair(1, 9, 0.5)]);
    expect(r).toEqual({ pairs: [], selfPairs: [], conflicts: [] });
  });
});

describe("correlationTable", () => {
  it("shows the pair the engine reads, 0 where none is stored, and no self-pair", () => {
    const t = correlationTable(assetClasses, [
      { classAId: 1, classBId: 1, correlation: 0.5 },
      { classAId: 1, classBId: 2, correlation: 0.3 },
      { classAId: 2, classBId: 1, correlation: -0.2 },
    ]);
    expect(t.names).toEqual(["Bonds", "Equity"]);
    expect(t.between("Equity", "Bonds")).toBe(-0.2);
    expect(t.between("Bonds", "Equity")).toBe(-0.2);
    expect(t.between("Equity", "Equity")).toBe(0);
    expect(correlationTable(assetClasses, []).names).toEqual([]);
  });
});
