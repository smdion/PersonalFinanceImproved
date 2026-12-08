/**
 * One budget item's amount in one column: a column an item stops short of
 * reads as missing ($0, named); a column outside the list is $0.
 */
import { describe, it, expect } from "vitest";
import {
  amountListWithColumn,
  budgetColumnSum,
  budgetItemAmount,
  budgetPushAmount,
  clampBudgetColumn,
  readableBudgetItemAmount,
  resolveBudgetColumn,
  storedAmountList,
  storedBudgetAmount,
  storedColumnAmount,
} from "@/lib/pure/budget/item-amount";

describe("budgetItemAmount", () => {
  it("reads the item's amount in a column of the list", () => {
    expect(budgetItemAmount([100, 0, 30], 1, 3)).toBe(0);
    expect(budgetItemAmount([100, 0, 30], 2, 3)).toBe(30);
  });

  it("reads a column outside the list as no budget", () => {
    expect(budgetItemAmount([100, 200], 2, 2)).toBe(0);
    expect(budgetItemAmount([100, 200], -1, 2)).toBe(0);
    expect(budgetItemAmount([], 0, 0)).toBe(0);
  });

  it("reads a column an item stops short of as missing: unreadable, counted as $0", () => {
    expect(readableBudgetItemAmount([100], 1, 3)).toBeNull();
    expect(budgetItemAmount([100], 1, 3)).toBe(0);
    expect(budgetItemAmount([100], 0, 3)).toBe(100);
  });
});

describe("clampBudgetColumn", () => {
  it("keeps a column inside the profile's columns", () => {
    const twoColumns = { columnLabels: ["Lean", "Standard"] };
    expect(clampBudgetColumn(twoColumns, 1)).toBe(1);
    expect(clampBudgetColumn(twoColumns, 5)).toBe(1);
    expect(clampBudgetColumn(twoColumns, -1)).toBe(0);
    expect(clampBudgetColumn(undefined, 3)).toBe(0);
    expect(clampBudgetColumn({ columnLabels: [] }, 0)).toBe(-1);
  });
});

describe("resolveBudgetColumn", () => {
  const twoColumns = { columnLabels: ["Lean", "Standard"] };

  it("reads a stored column setting as a column of the profile", () => {
    expect(resolveBudgetColumn(twoColumns, 1)).toBe(1);
    expect(resolveBudgetColumn(twoColumns, "1")).toBe(1);
  });

  it("clamps a setting past the profile's columns to its last", () => {
    expect(resolveBudgetColumn(twoColumns, 2)).toBe(1);
    expect(resolveBudgetColumn({ columnLabels: ["Base"] }, 1)).toBe(0);
    expect(resolveBudgetColumn(twoColumns, -1)).toBe(0);
  });

  it("reads an unset or unreadable setting as column 0", () => {
    expect(resolveBudgetColumn(twoColumns, undefined)).toBe(0);
    expect(resolveBudgetColumn(twoColumns, "abc")).toBe(0);
    expect(resolveBudgetColumn(twoColumns, 1.5)).toBe(0);
  });
});

describe("budgetColumnSum", () => {
  it("sums one column of the items", () => {
    const items = [{ amounts: [100, 200] }, { amounts: [50, 75] }];
    expect(budgetColumnSum(items, 1, 2)).toBe(275);
    expect(budgetColumnSum(items, 2, 2)).toBe(0);
  });

  it("sums a stored text amount as its number, never as text, and one that isn't a number as $0", () => {
    // As an install can store them (tag 0018 left "500" as text).
    const stored: number[] = JSON.parse('["500", "abc", " "]');
    const items = [{ amounts: [100, 200, 300] }, { amounts: stored }];
    expect(budgetColumnSum(items, 0, 3)).toBe(600);
    expect(budgetColumnSum(items, 1, 3)).toBe(200);
    expect(budgetColumnSum(items, 2, 3)).toBe(300);
  });
});

describe("storedBudgetAmount", () => {
  it("reads a number, or text that is one, and nothing else", () => {
    expect(storedBudgetAmount(12.5)).toBe(12.5);
    expect(storedBudgetAmount("500")).toBe(500);
    expect(storedBudgetAmount("-20.25")).toBe(-20.25);
    expect(storedBudgetAmount(" .5 ")).toBe(0.5);
    for (const unreadable of [
      "abc",
      "",
      " ",
      "0x10",
      "0b11",
      "1e3",
      "Infinity",
      null,
      {},
      [5],
    ])
      expect(storedBudgetAmount(unreadable)).toBeNull();
  });
});

describe("readableBudgetItemAmount", () => {
  it("is null for a stored value that isn't a number, $0 outside the list", () => {
    const stored: number[] = JSON.parse('["500", "abc"]');
    expect(readableBudgetItemAmount(stored, 0, 2)).toBe(500);
    expect(readableBudgetItemAmount(stored, 1, 2)).toBeNull();
    expect(readableBudgetItemAmount(stored, 2, 2)).toBe(0);
  });

  it("is null for saved amounts that aren't a list, never throwing", () => {
    for (const notAList of ["500", '{"0":5}', '"500"', "null"]) {
      const stored: number[] = JSON.parse(notAList);
      expect(readableBudgetItemAmount(stored, 0, 1)).toBeNull();
      expect(budgetColumnSum([{ amounts: stored }], 0, 1)).toBe(0);
    }
  });
});

describe("storedAmountList", () => {
  it("copies a stored list as stored, and is null for one that isn't a list", () => {
    const stored: number[] = JSON.parse('["500", 20]');
    const copy = storedAmountList(stored);
    expect(copy).toEqual(["500", 20]);
    expect(copy).not.toBe(stored);
    for (const notAList of ['{"0":5}', '"500"', "null"])
      expect(storedAmountList(JSON.parse(notAList))).toBeNull();
  });
});

describe("amountListWithColumn", () => {
  it("copies a list that has a place for the column, and is null for one that has none", () => {
    const stored: number[] = JSON.parse('["500", null, 20]');
    const copy = amountListWithColumn(stored, 1);
    expect(copy).toEqual(["500", null, 20]);
    expect(copy).not.toBe(stored);
    expect(amountListWithColumn(stored, 3)).toBeNull();
    expect(amountListWithColumn(stored, -1)).toBeNull();
    expect(amountListWithColumn(JSON.parse('{"0":5}'), 0)).toBeNull();
  });
});

describe("storedColumnAmount", () => {
  it("reads a column's stored value as stored, and none for a stored null, past a short list or off a non-list", () => {
    const stored: number[] = JSON.parse('["500", null, 20]');
    expect(storedColumnAmount(stored, 0)).toBe("500");
    expect(storedColumnAmount(stored, 1)).toBeUndefined();
    expect(storedColumnAmount(stored, 3)).toBeUndefined();
    expect(storedColumnAmount(JSON.parse('{"0":5}'), 0)).toBeUndefined();
  });
});

describe("budgetPushAmount", () => {
  it("pushes a readable amount, a linked one included", () => {
    expect(budgetPushAmount({ amounts: [40, 50] }, 1, 2)).toEqual({
      amount: 50,
      skip: null,
    });
    const linked = { amounts: [75], contribStatus: ["ok" as const] };
    expect(budgetPushAmount(linked, 0, 1)).toEqual({ amount: 75, skip: null });
  });

  it("names why it pushes nothing: unreadable, missing, or a profile amount it can't read", () => {
    const text: number[] = JSON.parse('["abc"]');
    expect(budgetPushAmount({ amounts: text }, 0, 1).skip).toBe("unreadable");
    expect(budgetPushAmount({ amounts: [] }, 0, 1).skip).toBe("missing");
    const linked = {
      amounts: [0],
      contribStatus: ["unreadable_in_profile" as const],
    };
    expect(budgetPushAmount(linked, 0, 1)).toEqual({
      amount: null,
      skip: "unreadable_in_profile",
    });
  });

  it("an unknown linked amount (no pay period) is skipped; a linked one the data says is none still pushes $0", () => {
    const noPayPeriod = {
      amounts: [0],
      contribStatus: ["no_pay_period" as const],
    };
    expect(budgetPushAmount(noPayPeriod, 0, 1)).toEqual({
      amount: null,
      skip: "no_pay_period",
    });
    for (const status of [
      "not_in_profile",
      "inactive_in_profile",
      "inactive_in_sandbox",
      "account_unavailable",
    ] as const) {
      const none = { amounts: [0], contribStatus: [status] };
      expect(budgetPushAmount(none, 0, 1)).toEqual({ amount: 0, skip: null });
    }
  });
});
