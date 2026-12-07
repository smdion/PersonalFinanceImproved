import { describe, expect, it } from "vitest";
import { yearAdjustmentBudget } from "@/lib/pure/retirement/year-adjustment-budget";

describe("yearAdjustmentBudget", () => {
  it("reads a typed amount as no budget", () => {
    expect(yearAdjustmentBudget({})).toBeNull();
  });

  it.each([
    ["with its column", { profileId: 3, column: 1 }],
    ["with no column", { profileId: 3, column: null }],
    ["of id 0", { profileId: 0, column: 0 }],
  ])("reads a Budget Profile %s as stored", (_, budget) => {
    expect(yearAdjustmentBudget({ budget })).toEqual(budget);
  });
});
