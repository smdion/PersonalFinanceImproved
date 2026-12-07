import { describe, it, expect } from "vitest";
import { resolveRetirementBudget } from "@/server/services/projection/engine-payload/retirement-budget";

const profile = {
  retirementBudgetProfileId: 3,
  retirementBudgetColumn: 1,
  retirementBudgetAmount: "90000",
};
const none = {
  retirementBudgetProfileId: null,
  retirementBudgetColumn: null,
  retirementBudgetAmount: null,
};

describe("resolveRetirementBudget", () => {
  it("returns the request's pick over the profile's", () => {
    expect(
      resolveRetirementBudget(
        {
          decumulationBudgetProfileId: 2,
          decumulationBudgetColumn: 0,
          decumulationExpenseOverride: 80_000,
        },
        profile,
      ),
    ).toEqual({ profileId: 2, column: 0, annualExpenses: 80_000 });
  });

  it("with nothing sent, returns the Retirement Profile's own", () => {
    expect(resolveRetirementBudget({}, profile)).toEqual({
      profileId: 3,
      column: 1,
      annualExpenses: 90_000,
    });
  });

  it("keeps a typed $0 Retirement budget", () => {
    expect(
      resolveRetirementBudget({}, { ...none, retirementBudgetAmount: "0" })
        .annualExpenses,
    ).toBe(0);
  });

  it("leaves out what the profile doesn't hold, so today's Budget applies", () => {
    const empty = {
      profileId: undefined,
      column: undefined,
      annualExpenses: undefined,
    };
    expect(resolveRetirementBudget({}, none)).toEqual(empty);
    expect(resolveRetirementBudget({}, undefined)).toEqual(empty);
  });
});
