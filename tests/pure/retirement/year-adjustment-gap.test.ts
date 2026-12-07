import { describe, expect, it } from "vitest";
import { yearAdjustmentGap } from "@/lib/pure/retirement/year-adjustment-gap";

describe("yearAdjustmentGap", () => {
  const profiles = [{ id: 1 }];

  it.each([
    ["a typed amount", { monthlyExpenses: 0 }, null],
    ["a negative typed amount", { monthlyExpenses: -1 }, "negative-amount"],
    [
      "a profile with its column",
      { monthlyExpenses: 0, budget: { profileId: 1, column: 0 } },
      null,
    ],
    [
      "a profile without its column",
      { monthlyExpenses: 0, budget: { profileId: 1, column: null } },
      "no-column",
    ],
    [
      "a gone profile",
      { monthlyExpenses: 0, budget: { profileId: 9, column: 0 } },
      "profile-gone",
    ],
    [
      "a gone profile without a column",
      { monthlyExpenses: 0, budget: { profileId: 9, column: null } },
      "profile-gone",
    ],
  ])("reads %s", (_, adjustment, gap) => {
    expect(yearAdjustmentGap(adjustment, profiles)).toBe(gap);
  });
});
