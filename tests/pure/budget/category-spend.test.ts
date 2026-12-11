/**
 * Expense comparison: net spending per category id in two periods, splits by
 * their parts, income and excluded names left out.
 */
import { describe, it, expect } from "vitest";
import { categorySpend } from "@/lib/pure/budget/category-spend";
import type { BudgetTransaction } from "@/lib/budget-api/types";
import { UNNAMED_CATEGORY_LABEL } from "@/lib/config/display-labels/budget-api";

const periods = {
  current: { start: "2026-11-01", end: "2026-11-30" },
  prior: { start: "2026-10-01", end: "2026-10-31" },
};

function tx(
  over: Partial<BudgetTransaction> & Pick<BudgetTransaction, "amount">,
): BudgetTransaction {
  return {
    id: "t",
    accountId: "a1",
    accountName: "Checking",
    date: "2026-11-10",
    payeeName: null,
    categoryId: "c-food",
    categoryName: "Food",
    memo: null,
    cleared: true,
    approved: true,
    deleted: false,
    ...over,
  };
}

const groups = [
  {
    name: "Home",
    categories: [
      { id: "c-food", name: "Food" },
      { id: "c-misc-home", name: "Misc" },
    ],
  },
  { name: "Car", categories: [{ id: "c-misc-car", name: "Misc" }] },
  {
    name: "Income",
    isIncome: true,
    categories: [{ id: "c-pay", name: "Pay" }],
  },
];

describe("categorySpend", () => {
  it("sums each category's current and prior period to the cent, outside dates left out", () => {
    const { categories: rows } = categorySpend(
      [
        tx({ amount: -10.1 }),
        tx({ amount: -20.2 }),
        tx({ amount: -60.6, date: "2026-10-03" }),
        tx({ amount: -99, date: "2026-09-30" }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(rows).toEqual([
      {
        id: "c-food",
        name: "Food",
        current: -30.3,
        prior: -60.6,
        diff: 30.3,
        percentChange: 50,
      },
    ]);
  });

  it("totals each period over the rows it shows, to the cent", () => {
    const { total } = categorySpend(
      [
        tx({ amount: -0.1 }),
        tx({ amount: -0.2, categoryId: "c-misc-car" }),
        tx({ amount: -7, date: "2026-10-03" }),
        tx({ amount: 5000, categoryId: "c-pay" }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(total).toEqual({ current: -0.3, prior: -7 });
  });

  it("names an unlisted category by its latest-dated line", () => {
    const { categories: rows } = categorySpend(
      [
        tx({
          amount: -1,
          categoryId: "c-new",
          categoryName: "Gas",
          date: "2026-10-02",
        }),
        tx({
          amount: -1,
          categoryId: "c-new",
          categoryName: "Fuel",
          date: "2026-11-20",
        }),
        tx({
          amount: -1,
          categoryId: "c-new",
          categoryName: "Gas",
          date: "2026-10-05",
        }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(rows.map((r) => r.name)).toEqual(["Fuel"]);
  });

  it("names an unlisted category by a named line even when a later line has no name", () => {
    const { categories: rows } = categorySpend(
      [
        tx({
          amount: -1,
          categoryId: "c-new",
          categoryName: null,
          date: "2026-11-20",
        }),
        tx({
          amount: -1,
          categoryId: "c-new",
          categoryName: "Gas",
          date: "2026-10-02",
        }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(rows.map((r) => r.name)).toEqual(["Gas"]);
  });

  it("names a category from the list, so a rename keeps one row", () => {
    const { categories: rows } = categorySpend(
      [
        tx({ amount: -5, categoryName: "Groceries" }),
        tx({ amount: -5, categoryName: "Food" }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(rows.map((r) => [r.name, r.current])).toEqual([["Food", -10]]);
  });

  it("keeps two categories with one name apart, each naming its group", () => {
    const { categories: rows } = categorySpend(
      [
        tx({ amount: -5, categoryId: "c-misc-home", categoryName: "Misc" }),
        tx({ amount: -8, categoryId: "c-misc-car", categoryName: "Misc" }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(rows.map((r) => [r.id, r.name, r.current])).toEqual([
      ["c-misc-car", "Misc (Car)", -8],
      ["c-misc-home", "Misc (Home)", -5],
    ]);
  });

  it("counts a split by its parts, and a parent with no parts by itself", () => {
    const part = (categoryId: string, amount: number) => ({
      categoryId,
      categoryName: null,
      amount,
      memo: null,
    });
    const { categories: rows } = categorySpend(
      [
        tx({
          amount: -100,
          categoryId: "c-split",
          categoryName: "Split",
          subtransactions: [part("c-food", -60), part("c-misc-car", -40)],
        }),
        tx({ amount: -3, categoryId: "c-misc-car", subtransactions: [] }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(rows.map((r) => [r.id, r.current])).toEqual([
      ["c-food", -60],
      ["c-misc-car", -43],
    ]);
  });

  it("leaves out income groups, excluded names, uncategorized and deleted lines", () => {
    const { categories: rows } = categorySpend(
      [
        tx({ amount: 5000, categoryId: "c-pay", categoryName: "Pay" }),
        tx({ amount: -1, categoryId: "c-x", categoryName: "Uncategorized" }),
        tx({ amount: -2, categoryId: null, categoryName: null }),
        tx({ amount: -4, deleted: true }),
        tx({ amount: -6 }),
      ],
      periods,
      groups,
      new Set(["Uncategorized"]),
    );
    expect(rows.map((r) => [r.id, r.current])).toEqual([["c-food", -6]]);
  });

  it("names a category missing from the list and its lines, and drops rows that net to zero", () => {
    const { categories: rows } = categorySpend(
      [
        tx({ amount: -4, categoryId: "c-gone", categoryName: null }),
        tx({ amount: -0.1, categoryId: "c-zero", categoryName: "Zero" }),
        tx({ amount: 0.1, categoryId: "c-zero", categoryName: "Zero" }),
      ],
      periods,
      groups,
      new Set(),
    );
    expect(rows).toEqual([
      {
        id: "c-gone",
        name: UNNAMED_CATEGORY_LABEL,
        current: -4,
        prior: 0,
        diff: -4,
        percentChange: null,
      },
    ]);
  });
});
