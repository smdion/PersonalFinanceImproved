import { describe, expect, it } from "vitest";
import { rankStrategyLevers } from "@/lib/pure/retirement/strategy-levers";

const lever = (
  label: string,
  successRate: number,
  successDelta: number,
  stabilityDelta: number,
) => ({ label, successRate, successDelta, stabilityDelta });

describe("rankStrategyLevers", () => {
  it('ranks by Portfolio Survival, then by "vs budget"', () => {
    const ranked = rankStrategyLevers([
      lever("budget only", 0.95, 0, 0.3),
      lever("small survival", 0.88, 0.03, 0),
      lever("big survival", 0.92, 0.1, -0.05),
      lever("small survival, more budget", 0.88, 0.03, 0.1),
    ]);
    expect(ranked.map((r) => r.label)).toEqual([
      "big survival",
      "small survival, more budget",
      "small survival",
    ]);
  });

  it('keeps a "vs budget" gain only while the lever\'s run clears the 90% bar', () => {
    const ranked = rankStrategyLevers([
      lever("costs survival, still passes", 0.91, -0.01, 0.2),
      lever("costs survival, below the bar", 0.85, -0.01, 0.4),
    ]);
    expect(ranked.map((r) => r.label)).toEqual([
      "costs survival, still passes",
    ]);
  });

  it("drops a change of 2 points or less", () => {
    const ranked = rankStrategyLevers([
      lever("one trial", 0.95, 0.005, 0),
      lever("two points", 0.95, 0, 0.02),
    ]);
    expect(ranked).toEqual([]);
  });

  it("keeps the top 3", () => {
    const ranked = rankStrategyLevers(
      [0.05, 0.04, 0.03, 0.06].map((d, i) => lever(`l${i}`, 0.95, d, 0)),
    );
    expect(ranked.map((r) => r.label)).toEqual(["l3", "l0", "l1"]);
  });
});
