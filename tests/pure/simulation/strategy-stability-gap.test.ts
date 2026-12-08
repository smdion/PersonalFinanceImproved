import { describe, expect, it } from "vitest";
import { strategyStabilityGap } from "@/lib/pure/simulation/strategy-stability-gap";

describe("strategyStabilityGap", () => {
  it('reads Portfolio Survival less "vs strategy"', () => {
    const gap = strategyStabilityGap({
      successRate: 0.97,
      spendingStabilityRate: 0.8,
    });
    expect(gap.sharePoints).toBe(17);
    expect(gap.alert).toBe(true);
  });

  it("shows the gap as the difference of the two rates' shown whole points", () => {
    // 85.7% and 70.0% show as 85 and 70 (rounded down), so the gap shows 15, not 16.
    const gap = strategyStabilityGap({
      successRate: 0.857,
      spendingStabilityRate: 0.7,
    });
    expect(gap.sharePoints).toBe(15);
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
