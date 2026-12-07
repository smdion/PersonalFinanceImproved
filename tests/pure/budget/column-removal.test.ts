import { describe, it, expect } from "vitest";
import {
  relocationParamsAfterColumnRemoval,
  shiftColumnAfterRemoval,
} from "@/lib/pure/budget/column-removal";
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

describe("relocationParamsAfterColumnRemoval", () => {
  const shift = (params: unknown) =>
    relocationParamsAfterColumnRemoval(params, 7, 1, 3);

  it("moves each column beside a profile id naming the profile", () => {
    expect(
      shift({
        currentProfileId: 7,
        currentBudgetColumn: 3,
        relocationProfileId: 8,
        relocationBudgetColumn: 3,
        yearAdjustments: [
          {
            year: 2030,
            budget: { profileId: 7, column: 2 },
            notes: "kept",
          },
          { year: 2031, monthlyExpenses: 900 },
          { year: 2032, budget: { profileId: 7, column: null } },
          { year: 2033, budget: { profileId: 8, column: 2 } },
        ],
        largePurchases: [{ name: "kept" }],
      }),
    ).toEqual({
      currentProfileId: 7,
      currentBudgetColumn: 2,
      relocationProfileId: 8,
      relocationBudgetColumn: 3,
      yearAdjustments: [
        {
          year: 2030,
          budget: { profileId: 7, column: 1 },
          notes: "kept",
        },
        { year: 2031, monthlyExpenses: 900 },
        { year: 2032, budget: { profileId: 7, column: null } },
        { year: 2033, budget: { profileId: 8, column: 2 } },
      ],
      largePurchases: [{ name: "kept" }],
    });
  });

  it("reads a stored digit string and writes a number", () => {
    expect(
      shift({ relocationProfileId: "7", relocationBudgetColumn: "2" }),
    ).toEqual({ relocationProfileId: "7", relocationBudgetColumn: 1 });
  });

  it("is null when nothing moves or the params can't be read", () => {
    expect(shift({ currentProfileId: 7, currentBudgetColumn: 0 })).toBeNull();
    expect(shift({ currentProfileId: 7, currentBudgetColumn: "x" })).toBeNull();
    expect(shift({ yearAdjustments: "not a list" })).toBeNull();
    expect(shift({ yearAdjustments: [null, 5] })).toBeNull();
    expect(shift([1, 2])).toBeNull();
    expect(shift(null)).toBeNull();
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
