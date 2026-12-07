import { describe, it, expect } from "vitest";
import { resolveRetirementBudget } from "@/server/services/projection/engine-payload/retirement-budget";

const none = {
  retirementBudgetProfileId: null,
  retirementBudgetColumn: null,
  retirementBudgetAmount: null,
};

describe("resolveRetirementBudget", () => {
  it("returns the Retirement Profile's own", () => {
    expect(
      resolveRetirementBudget({
        retirementBudgetProfileId: 3,
        retirementBudgetColumn: 1,
        retirementBudgetAmount: "90000",
      }),
    ).toEqual({ profileId: 3, column: 1, annualExpenses: 90_000 });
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
    };
    expect(resolveRetirementBudget(none)).toEqual(empty);
    expect(resolveRetirementBudget(undefined)).toEqual(empty);
  });
});
