/** Suggested cost basis from reported average cost. Invented figures only. */
import { describe, it, expect } from "vitest";
import { suggestCostBasis } from "@/lib/pure/accounts/cost-basis";

describe("suggestCostBasis", () => {
  it("sums shares × average cost, counting a $1 fund at its value", () => {
    expect(
      suggestCostBasis([
        { shares: 10, avgCostPerShare: 400, value: 5000 },
        { shares: 250.5, avgCostPerShare: null, value: 250.5 },
      ]),
    ).toEqual({
      suggested: 4250.5,
      unknownValue: 0,
      unvalued: 0,
      complete: true,
    });
  });

  it("reports holdings with no known cost instead of guessing", () => {
    expect(
      suggestCostBasis([
        { shares: 10, avgCostPerShare: 400, value: 5000 },
        { shares: 3, avgCostPerShare: null, value: 900 },
      ]),
    ).toEqual({
      suggested: 4000,
      unknownValue: 900,
      unvalued: 0,
      complete: false,
    });
  });

  it("a holding with no cost and no value leaves the suggestion incomplete, never $0", () => {
    expect(
      suggestCostBasis([
        { shares: 10, avgCostPerShare: 400, value: 5000 },
        { shares: 3, avgCostPerShare: null, value: null },
      ]),
    ).toEqual({
      suggested: 4000,
      unknownValue: 0,
      unvalued: 1,
      complete: false,
    });
  });

  it("has nothing to suggest without any known cost", () => {
    expect(
      suggestCostBasis([{ shares: 3, avgCostPerShare: null, value: 900 }]),
    ).toBeNull();
    expect(suggestCostBasis([])).toBeNull();
  });
});
