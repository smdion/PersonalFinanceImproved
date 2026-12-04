import { describe, it, expect } from "vitest";
import { resolveRetirementBudget } from "@/server/services/projection/engine-payload/retirement-budget";

describe("resolveRetirementBudget", () => {
  it("returns the request's pick", () => {
    expect(
      resolveRetirementBudget({
        decumulationBudgetProfileId: 2,
        decumulationBudgetColumn: 1,
        decumulationExpenseOverride: 90_000,
      }),
    ).toEqual({ profileId: 2, column: 1, annualExpenses: 90_000 });
  });

  it("leaves out what the request didn't pick, so today's Budget applies", () => {
    expect(resolveRetirementBudget({})).toEqual({
      profileId: undefined,
      column: undefined,
      annualExpenses: undefined,
    });
  });
});
