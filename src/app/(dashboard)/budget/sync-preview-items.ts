/** The Budget page's push and pull preview items: each linked item's Ledgr
 *  amount against the budget app's goal target. */
import {
  amountListWithColumn,
  budgetPushAmount,
  clampBudgetColumn,
  readableBudgetItemAmount,
  storedColumnAmount,
} from "@/lib/pure/budget/item-amount";
import type { RawItem } from "@/components/budget";
import type { PushPreviewItem } from "@/components/ui/push-preview-modal";

/** The budget app's goal target per Ledgr item id (the page's API actuals). */
type GoalTargets = ReadonlyMap<number, { goalTarget: number }>;

/** Diff items for the "push to API" modal. Ledgr's amount maps to YNAB's goal
 *  target (not month "budgeted"), as syncBudgetToApi writes. */
export function pushPreviewItems(
  rawItems: readonly RawItem[],
  apiActualsMap: GoalTargets,
  columnLabels: readonly string[],
  activeColumn: number,
): PushPreviewItem[] {
  const items: PushPreviewItem[] = [];
  const colIndex = clampBudgetColumn({ columnLabels }, activeColumn);
  for (const item of rawItems) {
    if (!item.apiCategoryId) continue;
    if (item.apiSyncDirection !== "push" && item.apiSyncDirection !== "both")
      continue;
    // Contribution-linked items keep `amounts` stale (see
    // resolveLinkedBudgetItemAmounts); the pushed figure is `contribAmounts`.
    const amounts = item.contribAmounts ?? item.amounts;
    const read = budgetPushAmount(
      { amounts, contribStatus: item.contribStatus },
      colIndex,
      columnLabels.length,
    );
    const actual = apiActualsMap.get(item.id);
    items.push({
      name: item.subcategory,
      field: "Goal Target",
      currentYnab: actual?.goalTarget ?? 0,
      newValue: read.amount ?? 0,
      ...(read.skip !== null && { skipReason: read.skip }),
    });
  }
  return items;
}

/** Diff items for the "pull from API" modal: current amount vs. YNAB's goal
 *  target, as syncBudgetFromApi reads. */
export function pullPreviewItems(
  rawItems: readonly RawItem[],
  apiActualsMap: GoalTargets,
  numCols: number,
  activeColumn: number,
): PushPreviewItem[] {
  const items: PushPreviewItem[] = [];
  for (const item of rawItems) {
    if (!item.apiCategoryId) continue;
    if (item.apiSyncDirection !== "pull" && item.apiSyncDirection !== "both")
      continue;
    const colIndex = activeColumn; // as the pull: never another column
    // As the pull: saved amounts with no such column are skipped (named); a
    // value there it can't read is filled in (shown as such, not $0).
    const skipReason =
      amountListWithColumn(item.amounts, colIndex) === null ? "missing" : null;
    const skipped = skipReason !== null;
    const currentValue = skipped
      ? null
      : readableBudgetItemAmount(item.amounts, colIndex, numCols);
    const currentReason =
      storedColumnAmount(item.amounts, colIndex) === undefined
        ? "missing"
        : "unreadable";
    const actual = apiActualsMap.get(item.id);
    items.push({
      name: item.subcategory,
      field: "Goal Target",
      currentYnab: currentValue ?? 0,
      newValue: actual?.goalTarget ?? 0,
      ...(skipReason && { skipReason }),
      ...(!skipped && currentValue === null && { currentReason }),
    });
  }
  return items;
}
