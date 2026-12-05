/**
 * A set bonus belongs to the year it was set for. As of TEST_NOW (2026-03-07), a bonus set for
 * 2025 gives way to the formula on Paycheck and in the salary history's current year; one set
 * for 2026 counts. Invented household only: 100,000 at 10% is a 10,000 formula bonus.
 */
import "./setup-mocks";
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));

import { adminSession, createTestCaller, seedJob, seedPerson } from "./setup";

/** Paycheck's household bonus and the history's current-year bonus, with a set 5,000 for `year`. */
async function bonusesWithSetBonusFor(year: number) {
  const ctx = await createTestCaller(adminSession);
  try {
    const personId = await seedPerson(ctx.db, "Set Bonus", "1985-06-15");
    seedJob(ctx.db, personId, {
      annualSalary: "100000",
      bonusPercent: "0.10",
      bonusOverride: { amount: 5_000, year },
      payPeriod: "biweekly",
      w4FilingStatus: "Single",
    });
    const paycheck = await ctx.caller.paycheck.computeSummary();
    const history = await ctx.caller.historical.computeSummary();
    const row = history.history.find((h) => h.year === 2026);
    return {
      paycheck: paycheck.householdIncome?.bonus,
      history: row?.salaryDetails["Set Bonus"]?.bonus,
    };
  } finally {
    ctx.cleanup();
  }
}

describe("a set bonus and its year", () => {
  it("set for 2025, read in 2026: Paycheck and the salary history read the formula's 10,000", async () => {
    expect(await bonusesWithSetBonusFor(2025)).toEqual({
      paycheck: 10_000,
      history: 10_000,
    });
  });

  it("set for 2026, read in 2026: both read the set 5,000", async () => {
    expect(await bonusesWithSetBonusFor(2026)).toEqual({
      paycheck: 5_000,
      history: 5_000,
    });
  });
});
