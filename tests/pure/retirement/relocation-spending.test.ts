import { describe, it, expect } from "vitest";
import { relocationExpenseSchedule } from "@/lib/pure/retirement/relocation-spending";
import { precomputePurchases } from "@/lib/pure/retirement/relocation";

// The engine's year 0 is 2026; retirement starts in 2030.
const base = {
  asOfDate: new Date(2026, 5, 15),
  retirementYear: 2030,
  expenseEndings: [{ year: 2028, accumulation: 0.25, decumulation: 0 }],
};
const spending = { annual: 48_000, inflationRate: 0.03 };

describe("relocationExpenseSchedule", () => {
  it("inflates the budget from the engine's year 0 and drops the ended loan share", () => {
    const from = relocationExpenseSchedule(base, spending, [], []);
    expect(from(2026)).toEqual([
      { year: 2026, value: 4000 },
      { year: 2027, value: 4000 * 1.03 },
      { year: 2028, value: 4000 * 1.03 ** 2 * 0.75 },
      { year: 2029, value: 4000 * 1.03 ** 3 * 0.75 },
    ]);
  });

  it("stops before the first retirement year", () => {
    const from = relocationExpenseSchedule(base, spending, [], []);
    expect(from(2030)).toEqual([]);
    expect(from(2029).map((y) => y.year)).toEqual([2029]);
  });

  it("spends a year's adjustment as given, and adds its large purchases", () => {
    const purchases = precomputePurchases([
      {
        name: "Furniture",
        purchasePrice: 10_000,
        purchaseYear: 2027,
        ongoingMonthlyCost: 100,
      },
    ]);
    const from = relocationExpenseSchedule(
      base,
      spending,
      [{ year: 2027, monthlyExpenses: 3000 }],
      purchases,
    );
    const [, y2027, y2028] = from(2026);
    expect(y2027).toEqual({ year: 2027, value: 3000 + 100 });
    expect(y2028).toEqual({
      year: 2028,
      value: 4000 * 1.03 ** 2 * 0.75 + 100,
    });
  });
});
