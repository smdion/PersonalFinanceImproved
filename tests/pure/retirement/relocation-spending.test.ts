import { describe, it, expect } from "vitest";
import {
  readTypedAmounts,
  relocationExpenseSchedule,
  resolveYearAdjustments,
  scenarioMonthlySpending,
} from "@/lib/pure/retirement/relocation-spending";
import { precomputePurchases } from "@/lib/pure/retirement/relocation";

// The engine's year 0 is 2026; retirement starts in 2030.
const base = {
  asOfDate: new Date(2026, 5, 15),
  retirementYear: 2030,
  expenseEndings: [{ year: 2028, accumulation: 0.25, decumulation: 0 }],
};
const spending = { annual: 48_000, inflationRate: 0.03 };

describe("relocationExpenseSchedule", () => {
  it("inflates the budget from the engine's year 0 and drops the ended loan share, each row marked nominal", () => {
    const from = relocationExpenseSchedule(base, spending, [], []);
    expect(from(2026)).toEqual([
      { year: 2026, value: 4000, nominal: true },
      { year: 2027, value: 4000 * 1.03, nominal: true },
      { year: 2028, value: 4000 * 1.03 ** 2 * 0.75, nominal: true },
      { year: 2029, value: 4000 * 1.03 ** 3 * 0.75, nominal: true },
    ]);
  });

  it("stops before the first retirement year", () => {
    const from = relocationExpenseSchedule(base, spending, [], []);
    expect(from(2030)).toEqual([]);
    expect(from(2029).map((y) => y.year)).toEqual([2029]);
  });

  it("spends a year's adjustment in today's dollars, inflated, and adds its large purchases", () => {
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
    expect(y2027).toEqual({
      year: 2027,
      value: 3000 * 1.03 + 100,
      nominal: true,
    });
    expect(y2028).toEqual({
      year: 2028,
      value: 4000 * 1.03 ** 2 * 0.75 + 100,
      nominal: true,
    });
  });

  it("inflates an adjustment as it inflates the budget, with no loan ending", () => {
    const from = relocationExpenseSchedule(
      base,
      spending,
      [{ year: 2029, monthlyExpenses: 3000 }],
      [],
    );
    expect(from(2029)).toEqual([
      { year: 2029, value: 3000 * 1.03 ** 3, nominal: true },
    ]);
  });
});

const profiles = [
  {
    id: 1,
    columnLabels: ["Standard", "Lean"],
    columnMonths: null,
    columnTotals: [4000.004, 3000],
  },
  {
    id: 2,
    columnLabels: ["Winter", "Summer"],
    columnMonths: [4, 8],
    columnTotals: [3000, 1500],
  },
];

describe("readTypedAmounts", () => {
  it("keeps $0 and more, and none, with no note", () => {
    expect(
      readTypedAmounts({
        currentExpenseOverride: 0,
        relocationExpenseOverride: null,
      }),
    ).toEqual({ current: 0, relocation: null, notes: [] });
  });

  it("reads a negative amount as none and names each one", () => {
    const read = readTypedAmounts({
      currentExpenseOverride: -500,
      relocationExpenseOverride: -0.5,
    });
    expect(read.current).toBeNull();
    expect(read.relocation).toBeNull();
    expect(read.notes).toEqual([
      "The Current Budget's custom amount, -$500.00 a month, is below $0, so it spends its Budget Profile. Enter $0 or more, or clear it.",
      "The Relocation Budget's custom amount, -$0.50 a month, is below $0, so it spends its Budget Profile. Enter $0 or more, or clear it.",
    ]);
  });
});

describe("scenarioMonthlySpending", () => {
  const spend = (profileId: number, column: number, typed: number | null) =>
    scenarioMonthlySpending(profiles, {
      profileId,
      column,
      typedMonthly: typed,
    });

  it("reads the column, rounded a year to the cent as the projection's budget is", () => {
    expect(spend(1, 1, null)).toBe(3000);
    expect(spend(1, 0, null)).toBe(48_000.05 / 12);
  });

  it("reads a column past the profile's as its last", () => {
    expect(spend(1, 5, null)).toBe(3000);
  });

  it("weighs every column of a weighted profile by its months", () => {
    expect(spend(2, 1, null)).toBe((3000 * 4 + 1500 * 8) / 12);
  });

  it("spends a typed amount, $0 included, over the profile", () => {
    expect(spend(1, 1, 0)).toBe(0);
    expect(spend(1, 1, 2500)).toBe(2500);
  });

  it("is null when no profile has its id, typed or not", () => {
    expect(spend(9, 0, null)).toBeNull();
    expect(spend(9, 0, 2500)).toBeNull();
  });
});

describe("resolveYearAdjustments", () => {
  it("reads a profile's column and keeps a typed amount", () => {
    expect(
      resolveYearAdjustments(
        [
          { year: 2027, monthlyExpenses: 0, profileId: 1, budgetColumn: 1 },
          { year: 2028, monthlyExpenses: 2500 },
        ],
        profiles,
      ),
    ).toEqual({
      adjustments: [
        {
          year: 2027,
          monthlyExpenses: 3000,
          profileId: 1,
          budgetColumn: 1,
        },
        { year: 2028, monthlyExpenses: 2500 },
      ],
      notes: [],
    });
  });

  it("reads a negative typed amount as no adjustment, and names its year", () => {
    expect(
      resolveYearAdjustments([{ year: 2029, monthlyExpenses: -200 }], []),
    ).toEqual({
      adjustments: [],
      notes: [
        "The 2029 year adjustment's typed amount is below $0, so 2029 spends the relocation budget. Type $0 or more, or pick a Budget Profile for 2029.",
      ],
    });
  });

  it("reads one naming a profile that no longer exists as no adjustment, and names its year", () => {
    const gone = {
      year: 2027,
      monthlyExpenses: 0,
      profileId: 9,
      budgetColumn: 0,
    };
    const typed = { year: 2028, monthlyExpenses: 2500 };
    const { adjustments, notes } = resolveYearAdjustments(
      [gone, typed],
      profiles,
    );
    expect(adjustments).toEqual([typed]);
    expect(notes).toEqual([
      "The 2027 year adjustment names a Budget Profile that no longer exists, so 2027 spends the relocation budget. Pick a Budget Profile or type an amount for 2027.",
    ]);
  });

  it("names a gone profile, not the missing column, for one with neither", () => {
    const { notes } = resolveYearAdjustments(
      [{ year: 2027, monthlyExpenses: 0, profileId: 9 }],
      profiles,
    );
    expect(notes).toEqual([
      "The 2027 year adjustment names a Budget Profile that no longer exists, so 2027 spends the relocation budget. Pick a Budget Profile or type an amount for 2027.",
    ]);
  });

  it("reads one naming a profile with no column as no adjustment, with a note that says so", () => {
    const noColumn = { year: 2027, monthlyExpenses: 0, profileId: 1 };
    const typed = { year: 2028, monthlyExpenses: 2500 };
    const { adjustments, notes } = resolveYearAdjustments(
      [noColumn, typed],
      profiles,
    );
    expect(adjustments).toEqual([typed]);
    expect(notes).toEqual([
      "The 2027 year adjustment names a Budget Profile but no column, so 2027 spends the relocation budget. Pick a column or type an amount for 2027.",
    ]);
  });
});
