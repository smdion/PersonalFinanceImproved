/**
 * Tests for the mix's median rate in random.ts: the fixed-return line's and
 * the holdings' compounding rate (SIM-18).
 * Covers: portfolioMedianRate.
 */
import { describe, it, expect } from "vitest";
import {
  blendedReturnStats,
  buildCorrelationMatrix,
  geometricMean,
  portfolioMedianRate,
} from "@/lib/pure/simulation/random";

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
