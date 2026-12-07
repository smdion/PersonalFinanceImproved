import { describe, it, expect } from "vitest";
import {
  readLargePurchases,
  readScenarioAmounts,
  readTypedAmounts,
  relocationExpenseSchedule,
  resolveYearAdjustments,
  scenarioMonthlySpending,
} from "@/lib/pure/retirement/relocation-spending";
import { precomputePurchases } from "@/lib/pure/retirement/relocation";
import { yearAdjustmentSchema } from "@/lib/db/shapes/relocation-scenario";
import { READABLE } from "../../db/year-adjustment-budget-cases";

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

describe("readLargePurchases", () => {
  const house = {
    name: "House",
    purchasePrice: 300_000,
    downPaymentPercent: 0.2,
    loanRate: 0.065,
    loanTermYears: 30,
    ongoingMonthlyCost: 300,
    saleProceeds: 0,
    purchaseYear: 2030,
  };

  it("keeps a purchase a save takes, and a field left out, with no note", () => {
    const car = { name: "Car", purchasePrice: 0, purchaseYear: 2031 };
    expect(readLargePurchases([house, car])).toEqual({
      purchases: [house, car],
      notes: [],
    });
  });

  it("reads a negative amount as $0, a rate within 0–100% and a term as a whole number of years from 0 to 50, naming each field", () => {
    const read = readLargePurchases([
      {
        name: "Cabin",
        purchasePrice: -5000,
        downPaymentPercent: 1.5,
        loanRate: -0.01,
        loanTermYears: 7.5,
        ongoingMonthlyCost: -20,
        saleProceeds: -0.5,
        purchaseYear: 2031,
      },
      { ...house, downPaymentPercent: -0.2, loanRate: 6.5, loanTermYears: 51 },
      { ...house, name: "Boat", loanTermYears: -1 },
    ]);
    expect(read.purchases).toEqual([
      {
        name: "Cabin",
        purchasePrice: 0,
        downPaymentPercent: 1,
        loanRate: 0,
        loanTermYears: 8,
        ongoingMonthlyCost: 0,
        saleProceeds: 0,
        purchaseYear: 2031,
      },
      { ...house, downPaymentPercent: 0, loanRate: 1, loanTermYears: 50 },
      { ...house, name: "Boat", loanTermYears: 0, downPaymentPercent: 1 },
    ]);
    const fix = "To change it, remove the purchase and add it again.";
    expect(read.notes).toEqual([
      `Large purchase "Cabin", Purchase Price: -$5,000.00. An amount is $0 or more, so it counts as $0.00. ${fix}`,
      `Large purchase "Cabin", Down Payment: 150%. A rate is 0% to 100%, so it counts as 100%. ${fix}`,
      `Large purchase "Cabin", Loan Rate: -1%. A rate is 0% to 100%, so it counts as 0%. ${fix}`,
      `Large purchase "Cabin", Loan Term: 7.5 years. A term is a whole number of years from 0 to 50, so it counts as 8 years. ${fix}`,
      `Large purchase "Cabin", Ongoing Monthly Cost: -$20.00. An amount is $0 or more, so it counts as $0.00. ${fix}`,
      `Large purchase "Cabin", Sale Proceeds: -$0.50. An amount is $0 or more, so it counts as $0.00. ${fix}`,
      `Large purchase "House", Down Payment: -20%. A rate is 0% to 100%, so it counts as 0%. ${fix}`,
      `Large purchase "House", Loan Rate: 650%. A rate is 0% to 100%, so it counts as 100%. ${fix}`,
      `Large purchase "House", Loan Term: 51 years. A term is a whole number of years from 0 to 50, so it counts as 50 years. ${fix}`,
      `Large purchase "Boat", Loan Term: -1 year. A term is a whole number of years from 0 to 50, so it counts as 0 years. ${fix}`,
      `Large purchase "Boat" is financed with no Loan Term, so it counts as paid in full in 2030. To spread its cost, remove the purchase and add it again with a Loan Term.`,
    ]);
  });

  it("reads a financed purchase with no loan term, or a term of 0, as paid in full in its year, and names it", () => {
    const car = {
      name: "Car",
      purchasePrice: 30_000,
      downPaymentPercent: 0.2,
      loanRate: 0.06,
      purchaseYear: 2030,
    };
    const van = { ...car, name: "Van", loanTermYears: 0, purchaseYear: 2031 };
    const cash = { ...car, name: "Cash", downPaymentPercent: 1 };
    const read = readLargePurchases([car, van, cash]);
    expect(read.purchases).toEqual([
      { ...car, downPaymentPercent: 1 },
      { ...van, downPaymentPercent: 1 },
      cash,
    ]);
    expect(read.notes).toEqual([
      'Large purchase "Car" is financed with no Loan Term, so it counts as paid in full in 2030. To spread its cost, remove the purchase and add it again with a Loan Term.',
      'Large purchase "Van" is financed with no Loan Term, so it counts as paid in full in 2031. To spread its cost, remove the purchase and add it again with a Loan Term.',
    ]);
  });
});

describe("readScenarioAmounts", () => {
  it("reads the typed amounts and the large purchases, with both notes in that order", () => {
    const purchase = { name: "Car", purchasePrice: -1, purchaseYear: 2031 };
    const read = readScenarioAmounts({
      currentExpenseOverride: -500,
      relocationExpenseOverride: 3000,
      largePurchases: [purchase],
    });
    expect(read).toEqual({
      current: null,
      relocation: 3000,
      largePurchases: [{ ...purchase, purchasePrice: 0 }],
      notes: [
        ...readTypedAmounts({
          currentExpenseOverride: -500,
          relocationExpenseOverride: 3000,
        }).notes,
        ...readLargePurchases([purchase]).notes,
      ],
    });
    expect(read.notes).toHaveLength(2);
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
          {
            year: 2027,
            monthlyExpenses: 0,
            budget: { profileId: 1, column: 1 },
          },
          { year: 2028, monthlyExpenses: 2500 },
        ],
        profiles,
      ),
    ).toEqual({
      adjustments: [
        {
          year: 2027,
          monthlyExpenses: 3000,
          budget: { profileId: 1, column: 1 },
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
      budget: { profileId: 9, column: 0 },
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
      [
        {
          year: 2027,
          monthlyExpenses: 0,
          budget: { profileId: 9, column: null },
        },
      ],
      profiles,
    );
    expect(notes).toEqual([
      "The 2027 year adjustment names a Budget Profile that no longer exists, so 2027 spends the relocation budget. Pick a Budget Profile or type an amount for 2027.",
    ]);
  });

  it("reads one naming a profile with no column as no adjustment, with a note that says so", () => {
    const noColumn = {
      year: 2027,
      monthlyExpenses: 0,
      budget: { profileId: 1, column: null },
    };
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

  // The year-adjustment-budget tag's case list: each stored kind, as a page opened before the
  // upgrade sends it and as the tag stores it, resolves as before the tag.
  it("resolves every stored kind the same before and after the tag", () => {
    const read = (entries: readonly Record<string, unknown>[]) =>
      resolveYearAdjustments(
        entries.map((e) => yearAdjustmentSchema.parse(e)),
        profiles,
      );
    const before = read(READABLE.map(([, entry]) => entry));
    expect(read(READABLE.map(([, , entry]) => entry))).toEqual(before);
    expect(before.adjustments.map((a) => [a.year, a.monthlyExpenses])).toEqual([
      [2028, 3500],
      [2029, 3000],
      [2030, 48_000.05 / 12],
      [2032, 800],
    ]);
    expect(before.notes.map((n) => n.slice(0, 9))).toEqual([
      "The 2031 ",
      "The 2033 ",
      "The 2034 ",
      "The 2035 ",
    ]);
  });
});
