import { describe, expect, it } from "vitest";
import { strategyStabilityGap } from "@/lib/pure/simulation/strategy-stability-gap";

describe("strategyStabilityGap", () => {
  it('reads Portfolio Survival less "vs strategy"', () => {
    const gap = strategyStabilityGap({
      successRate: 0.97,
      spendingStabilityRate: 0.8,
    });
    expect(gap.share).toBeCloseTo(0.17, 12);
    expect(gap.alert).toBe(true);
  });

  it("raises no alert at or under the 10-point gap", () => {
    expect(
      strategyStabilityGap({ successRate: 0.9, spendingStabilityRate: 0.85 })
        .alert,
    ).toBe(false);
    expect(
      strategyStabilityGap({ successRate: 0.95, spendingStabilityRate: 0.95 })
        .alert,
    ).toBe(false);
  });
});
