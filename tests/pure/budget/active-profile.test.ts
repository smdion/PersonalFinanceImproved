import { describe, it, expect } from "vitest";
import { pickActiveBudgetProfile } from "@/lib/pure/budget/active-profile";
import { pickBudgetProfileOrActive } from "@/lib/pure/budget/picked-profile";
import { resolveSyncTarget } from "@/lib/pure/budget/sync-target";

const low = { id: 4, isActive: true, columnLabels: ["A"] };
const high = { id: 9, isActive: true, columnLabels: ["A"] };
const inactive = { id: 1, isActive: false, columnLabels: ["A"] };

describe("pickActiveBudgetProfile", () => {
  it("reads two rows marked active as the lowest id, in either row order", () => {
    expect(pickActiveBudgetProfile([low, high])).toBe(low);
    expect(pickActiveBudgetProfile([high, low])).toBe(low);
    expect(pickActiveBudgetProfile([high, inactive, low])).toBe(low);
  });

  it("reads one row marked active as that row, and none as no profile", () => {
    expect(pickActiveBudgetProfile([inactive, high])).toBe(high);
    expect(pickActiveBudgetProfile([inactive])).toBeUndefined();
    expect(pickActiveBudgetProfile([])).toBeUndefined();
  });

  it("gives the same profile to the readers built on it, in either row order", () => {
    for (const rows of [
      [low, high],
      [high, low],
    ]) {
      expect(pickBudgetProfileOrActive(rows, null)).toBe(low);
      expect(resolveSyncTarget(undefined, rows).profile).toBe(low);
    }
  });
});
