import { describe, it, expect } from "vitest";
import { resolveRetirementBudget } from "@/lib/pure/budget/retirement-budget";

const none = {
  name: "Base",
  retirementBudgetProfileId: null,
  retirementBudgetColumn: null,
  retirementBudgetAmount: null,
};
const active = { id: 1, isActive: true };
const lean = { id: 3, isActive: false };
const budgets = [active, lean];

describe("resolveRetirementBudget", () => {
  it("returns the Retirement Profile's own", () => {
    expect(
      resolveRetirementBudget(
        {
          name: "Base",
          retirementBudgetProfileId: 3,
          retirementBudgetColumn: 1,
          retirementBudgetAmount: "90000",
        },
        budgets,
      ),
    ).toEqual({
      profile: lean,
      pickGone: false,
      column: 1,
      annualExpenses: 90_000,
      notes: [],
    });
  });

  it("keeps a typed $0 Retirement budget", () => {
    expect(
      resolveRetirementBudget({ ...none, retirementBudgetAmount: "0" }, budgets)
        .annualExpenses,
    ).toBe(0);
  });

  it("leaves out what the profile doesn't hold, so today's Budget applies", () => {
    const empty = {
      profile: active,
      pickGone: false,
      column: undefined,
      annualExpenses: undefined,
      notes: [],
    };
    expect(resolveRetirementBudget(none, budgets)).toEqual(empty);
    expect(resolveRetirementBudget(undefined, budgets)).toEqual(empty);
  });

  it("reads a pick naming a gone Budget Profile as today's Budget, its column too", () => {
    const read = resolveRetirementBudget(
      { ...none, retirementBudgetProfileId: 9, retirementBudgetColumn: 1 },
      budgets,
    );
    expect(read).toMatchObject({ profile: active, pickGone: true });
    expect(read.column).toBeUndefined();
    expect(read.notes).toEqual([]);
  });

  it.each([["abc"], ["-5"], [""]])(
    "leaves out a saved amount %j, with a note naming the profile",
    (amount) => {
      const read = resolveRetirementBudget(
        { ...none, retirementBudgetAmount: amount },
        budgets,
      );
      expect(read.annualExpenses).toBeUndefined();
      expect(read.notes).toEqual([
        `The Retirement budget amount saved in Retirement Profile "Base" can't be read, so this spends the budget's lines. Set it again on its Retirement tab.`,
      ]);
    },
  );

  it("leaves out a saved column below 0, with a note", () => {
    const read = resolveRetirementBudget(
      { ...none, retirementBudgetColumn: -1 },
      budgets,
    );
    expect(read.column).toBeUndefined();
    expect(read.notes).toEqual([
      `The Retirement budget column saved in Retirement Profile "Base" can't be read, so this uses the active column. Set it again on its Retirement tab.`,
    ]);
  });
});
