import { describe, expect, it } from "vitest";
import { yearAdjustmentGap } from "@/lib/pure/retirement/year-adjustment-gap";

describe("yearAdjustmentGap", () => {
  const profiles = [{ id: 1 }];

  it.each([
    ["a typed amount", {}, null],
    ["a profile with its column", { profileId: 1, budgetColumn: 0 }, null],
    ["a profile without its column", { profileId: 1 }, "no-column"],
    ["a gone profile", { profileId: 9, budgetColumn: 0 }, "profile-gone"],
    ["a gone profile without a column", { profileId: 9 }, "profile-gone"],
  ])("reads %s", (_, adjustment, gap) => {
    expect(yearAdjustmentGap(adjustment, profiles)).toBe(gap);
  });
});
