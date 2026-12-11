/**
 * A transaction's lines: a split by its parts on the parent's date, else the
 * transaction itself; deleted ones have none.
 */
import { describe, it, expect } from "vitest";
import { transactionLines } from "@/lib/pure/budget/transaction-lines";
import type { BudgetTransaction } from "@/lib/budget-api/types";

function tx(over: Partial<BudgetTransaction>): BudgetTransaction {
  return {
    id: "t",
    accountId: "a1",
    accountName: "Checking",
    date: "2026-11-10",
    amount: -10,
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

const part = (categoryId: string, amount: number) => ({
  categoryId,
  categoryName: null,
  amount,
  memo: null,
});

describe("transactionLines", () => {
  it("gives a split's parts on its date, never the parent's own category", () => {
    expect(
      transactionLines([
        tx({
          amount: -100,
          categoryId: "c-parent",
          subtransactions: [part("c-a", -60), part("c-b", -40)],
        }),
      ]),
    ).toEqual([
      {
        categoryId: "c-a",
        categoryName: null,
        amount: -60,
        date: "2026-11-10",
      },
      {
        categoryId: "c-b",
        categoryName: null,
        amount: -40,
        date: "2026-11-10",
      },
    ]);
  });

  it("gives an unsplit transaction (or one with no parts left) itself, and a deleted one nothing", () => {
    expect(
      transactionLines([
        tx({ amount: -3, subtransactions: [] }),
        tx({ amount: -4 }),
        tx({ amount: -5, deleted: true }),
      ]).map((l) => l.amount),
    ).toEqual([-3, -4]);
  });
});
