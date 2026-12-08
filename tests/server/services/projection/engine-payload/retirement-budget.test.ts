import { describe, it, expect } from "vitest";
import { resolveRetirementBudget } from "@/server/services/projection/engine-payload/retirement-budget";

const none = {
  name: "Base",
  retirementBudgetProfileId: null,
  retirementBudgetColumn: null,
  retirementBudgetAmount: null,
};

describe("resolveRetirementBudget", () => {
  it("returns the Retirement Profile's own", () => {
    expect(
      resolveRetirementBudget({
        name: "Base",
        retirementBudgetProfileId: 3,
        retirementBudgetColumn: 1,
        retirementBudgetAmount: "90000",
      }),
    ).toEqual({ profileId: 3, column: 1, annualExpenses: 90_000, notes: [] });
  });

  it("keeps a typed $0 Retirement budget", () => {
    expect(
      resolveRetirementBudget({ ...none, retirementBudgetAmount: "0" })
        .annualExpenses,
    ).toBe(0);
  });

  it("leaves out what the profile doesn't hold, so today's Budget applies", () => {
    const empty = {
      profileId: undefined,
      column: undefined,
      annualExpenses: undefined,
      notes: [],
    };
    expect(resolveRetirementBudget(none)).toEqual(empty);
    expect(resolveRetirementBudget(undefined)).toEqual(empty);
  });

  it.each([["abc"], ["-5"], [""]])(
    "leaves out a saved amount %j, with a note naming the profile",
    (amount) => {
      const read = resolveRetirementBudget({
        ...none,
        retirementBudgetAmount: amount,
      });
      expect(read.annualExpenses).toBeUndefined();
      expect(read.notes).toEqual([
        `The Retirement budget amount saved in Retirement Profile "Base" can't be read, so this spends the budget's lines. Set it again on its Retirement tab.`,
      ]);
    },
  );

  it("leaves out a saved column below 0, with a note", () => {
    const read = resolveRetirementBudget({
      ...none,
      retirementBudgetColumn: -1,
    });
    expect(read.column).toBeUndefined();
    expect(read.notes).toEqual([
      `The Retirement budget column saved in Retirement Profile "Base" can't be read, so this uses the active column. Set it again on its Retirement tab.`,
    ]);
  });
});
