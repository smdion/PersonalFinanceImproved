/** What a budget app's push or pull does to each linked item of the profile
 *  it syncs: the one plan its preview shows and its write carries out. */
import type { ApiSyncDirection } from "@/lib/config/enum-values";
import type { PushSkipReason } from "@/lib/config/push-skip-labels";
import { roundToCents } from "@/lib/utils/math";
import {
  amountListWithColumn,
  budgetPushAmount,
  readableBudgetItemAmount,
  storedColumnAmount,
  type PushAmountSource,
} from "./item-amount";

/** The budget app's goal target per category id, from its cached month;
 *  null for a category with no goal. */
export type MonthGoalTargets = ReadonlyMap<string, number | null>;

/** A budget item with its link to a budget app category. */
export type SyncLinkedItem = {
  subcategory: string;
  amounts: readonly number[];
  apiCategoryId: string | null;
  apiSyncDirection: ApiSyncDirection;
};

/** One item a push sends (`amount`), or names and leaves out (`skip`). */
export type PushPlanEntry<T> = {
  item: T;
  categoryId: string;
  /** The budget app's goal target now; null when its month holds none. */
  current: number | null;
} & ({ amount: number; skip: null } | { amount: null; skip: PushSkipReason });

/** One item a pull writes (`amounts`, its column set to the goal target), or
 *  names and leaves out (null: its saved amounts have no such column). */
export type PullPlanEntry<T> = {
  item: T;
  categoryId: string;
  goalTarget: number;
  amounts: number[] | null;
  /** The saved amount it replaces, or why it can't be read (the pull fills
   *  it in); null for an item it leaves out. */
  current:
    | { amount: number; reason: null }
    | { amount: null; reason: "unreadable" | "missing" }
    | null;
};

function linkedFor<T extends SyncLinkedItem>(
  items: readonly T[],
  direction: "push" | "pull",
) {
  return items.flatMap((item) =>
    item.apiCategoryId !== null &&
    (item.apiSyncDirection === direction || item.apiSyncDirection === "both")
      ? [{ item, categoryId: item.apiCategoryId }]
      : [],
  );
}

/** The push of `column` (of `columns`): each push-linked item's amount
 *  (budgetPushAmount; a linked item's resolved amounts), or why it has none. */
export function planBudgetPush<T extends SyncLinkedItem & PushAmountSource>(
  items: readonly T[],
  month: MonthGoalTargets,
  column: number,
  columns: number,
): PushPlanEntry<T>[] {
  return linkedFor(items, "push").map(({ item, categoryId }) => ({
    item,
    categoryId,
    current: month.get(categoryId) ?? null,
    ...budgetPushAmount(item, column, columns),
  }));
}

/** The pull into `column` (of `columns`): each pull-linked item whose
 *  category has a goal this month. Saved amounts with no such column are left
 *  out; the other columns keep what they hold. */
export function planBudgetPull<T extends SyncLinkedItem>(
  items: readonly T[],
  month: MonthGoalTargets,
  column: number,
  columns: number,
): PullPlanEntry<T>[] {
  const entries: PullPlanEntry<T>[] = [];
  for (const { item, categoryId } of linkedFor(items, "pull")) {
    const goal = month.get(categoryId);
    // No goal: nothing to pull, and writing 0 would wipe the amount.
    if (goal == null) continue;
    const goalTarget = roundToCents(goal);
    const amounts = amountListWithColumn(item.amounts, column);
    const entry = { item, categoryId, goalTarget };
    if (amounts === null) {
      entries.push({ ...entry, amounts, current: null });
      continue;
    }
    amounts[column] = goalTarget;
    const amount = readableBudgetItemAmount(item.amounts, column, columns);
    const reason =
      storedColumnAmount(item.amounts, column) === undefined
        ? "missing"
        : "unreadable";
    const current: PullPlanEntry<T>["current"] =
      amount === null ? { amount, reason } : { amount, reason: null };
    entries.push({ ...entry, amounts, current });
  }
  return entries;
}
