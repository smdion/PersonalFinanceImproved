/**
 * The budget sync plan: what a push sends and a pull writes for each linked
 * item. An amount a sync can't read is named with its reason, never sent or
 * shown as $0.
 */
import { describe, it, expect } from "vitest";
import {
  planBudgetPull,
  planBudgetPush,
  type SyncLinkedItem,
} from "@/lib/pure/budget/sync-plan";
import type { ContributionResolutionStatus } from "@/lib/config/contribution-resolution-labels";

type Item = SyncLinkedItem & {
  contribStatus?: ContributionResolutionStatus[] | null;
};

const item = (
  subcategory: string,
  stored: string,
  apiSyncDirection: Item["apiSyncDirection"],
  extra: Partial<Item> = {},
): Item => ({
  subcategory,
  amounts: JSON.parse(stored) as number[],
  apiCategoryId: `cat-${subcategory}`,
  apiSyncDirection,
  ...extra,
});

describe("planBudgetPush", () => {
  it("sends a readable amount and names each one it can't, with its reason", () => {
    const entries = planBudgetPush(
      [
        item("Snacks", '["abc"]', "push"),
        item("Short", "[]", "push"),
        item("Odd", '{"0":5}', "push"),
        item("Gap", "[null]", "push"),
        item("Rent", "[1200]", "both"),
      ],
      new Map([["cat-Rent", 1000]]),
      0,
      1,
    );
    const named = (name: string) =>
      entries.find((e) => e.item.subcategory === name)!;
    expect(named("Snacks")).toMatchObject({ amount: null, skip: "unreadable" });
    // No saved amount for the column (none stored, null, or not a list): missing.
    for (const name of ["Short", "Odd", "Gap"])
      expect(named(name)).toMatchObject({ amount: null, skip: "missing" });
    expect(named("Rent")).toMatchObject({
      categoryId: "cat-Rent",
      current: 1000,
      amount: 1200,
      skip: null,
    });
  });

  it("names a linked item whose contribution amount is unknown, each with its reason", () => {
    const linked = (name: string, status: ContributionResolutionStatus) =>
      item(name, "[100]", "push", { contribStatus: [status] });
    const entries = planBudgetPush(
      [
        linked("Unread", "unreadable_in_profile"),
        linked("Read", "ok"),
        linked("No Pay", "no_pay_period"),
      ],
      new Map(),
      0,
      1,
    );
    expect(entries.map((e) => [e.item.subcategory, e.amount, e.skip])).toEqual([
      ["Unread", null, "unreadable_in_profile"],
      ["Read", 100, null],
      ["No Pay", null, "no_pay_period"],
    ]);
  });

  it("leaves out an item linked for pull only or not linked, and reads no goal as none", () => {
    const entries = planBudgetPush(
      [
        item("Pulled", "[5]", "pull"),
        item("Unlinked", "[5]", "push", { apiCategoryId: null }),
        item("New", "[5]", "push"),
      ],
      new Map([["cat-New", null]]),
      0,
      1,
    );
    expect(entries).toEqual([
      expect.objectContaining({ current: null, amount: 5 }),
    ]);
  });
});

describe("planBudgetPull", () => {
  it("writes the goal target into its column and names a saved amount it can't read", () => {
    const goals = new Map<string, number | null>(
      ["Snacks", "Odd", "Short", "Gap", "Rent"].map((n) => [`cat-${n}`, 80]),
    );
    const entries = planBudgetPull(
      [
        item("Snacks", '["abc"]', "pull"), // the pull replaces it
        item("Odd", '{"0":5}', "pull"), // not a list: the pull skips it
        item("Short", "[]", "pull"), // no stored column: the pull skips it
        item("Gap", "[null]", "pull"), // no saved amount: the pull fills it
        item("Rent", "[1200]", "both"),
      ],
      goals,
      0,
      1,
    );
    const named = (name: string) =>
      entries.find((e) => e.item.subcategory === name)!;
    expect(named("Snacks")).toMatchObject({
      amounts: [80],
      current: { amount: null, reason: "unreadable" },
    });
    expect(named("Gap")).toMatchObject({
      amounts: [80],
      current: { amount: null, reason: "missing" },
    });
    expect(named("Odd")).toMatchObject({ amounts: null, current: null });
    expect(named("Short")).toMatchObject({ amounts: null, current: null });
    expect(named("Rent")).toMatchObject({
      goalTarget: 80,
      amounts: [80],
      current: { amount: 1200, reason: null },
    });
  });

  it("writes only its own column; one past the item's amounts is left out", () => {
    const goals = new Map([["cat-Rent", 99.999]]);
    const two = planBudgetPull([item("Rent", "[10,20]", "pull")], goals, 1, 2);
    expect(two[0]).toMatchObject({ goalTarget: 100, amounts: [10, 100] });
    const one = planBudgetPull([item("Rent", "[1200]", "pull")], goals, 1, 2);
    expect(one[0]).toMatchObject({ amounts: null });
  });

  it("leaves out a category with no goal or none this month, and an item linked for push only", () => {
    const entries = planBudgetPull(
      [
        item("NoGoal", "[5]", "pull"),
        item("Gone", "[5]", "pull"),
        item("Pushed", "[5]", "push"),
      ],
      new Map([
        ["cat-NoGoal", null],
        ["cat-Pushed", 9],
      ]),
      0,
      1,
    );
    expect(entries).toEqual([]);
  });
});
