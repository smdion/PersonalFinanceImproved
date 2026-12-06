import { describe, it, expect } from "vitest";
import { shiftColumnAfterRemoval } from "@/lib/pure/budget/column-removal";
import { pickBudgetProfileOrActive } from "@/lib/pure/budget/picked-profile";

describe("shiftColumnAfterRemoval", () => {
  it("moves a later column back one", () => {
    expect(shiftColumnAfterRemoval(3, 1, 3)).toBe(2);
    expect(shiftColumnAfterRemoval(2, 1, 3)).toBe(1);
  });

  it("keeps an earlier column, and a below-0 mark of none chosen", () => {
    expect(shiftColumnAfterRemoval(0, 1, 3)).toBe(0);
    expect(shiftColumnAfterRemoval(-1, 0, 3)).toBe(-1);
  });

  it("keeps the removed column's index, which now names the next column", () => {
    expect(shiftColumnAfterRemoval(1, 1, 3)).toBe(1);
  });

  it("gives the last column's setting to the new last column", () => {
    expect(shiftColumnAfterRemoval(3, 3, 3)).toBe(2);
    expect(shiftColumnAfterRemoval(9, 1, 3)).toBe(2);
  });
});

describe("pickBudgetProfileOrActive", () => {
  const profiles = [
    { id: 1, isActive: false },
    { id: 2, isActive: true },
  ];

  it("reads the picked profile, else the active one", () => {
    expect(pickBudgetProfileOrActive(profiles, 1)).toBe(profiles[0]);
    expect(pickBudgetProfileOrActive(profiles, null)).toBe(profiles[1]);
    expect(pickBudgetProfileOrActive(profiles, undefined)).toBe(profiles[1]);
  });

  it("reads a pick naming no profile as none chosen", () => {
    expect(pickBudgetProfileOrActive(profiles, 9)).toBe(profiles[1]);
  });
});
