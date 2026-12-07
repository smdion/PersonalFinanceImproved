/** Why a relocation year adjustment can't be spent. */
import type { RelocationYearAdjustment } from "@/lib/pure/retirement/relocation.types";
import { yearAdjustmentBudget } from "@/lib/pure/retirement/year-adjustment-budget";

export type YearAdjustmentGap =
  "profile-gone" | "no-column" | "negative-amount";

/** A gone profile first, then a missing column; a typed amount below $0 (the save refuses one; a
 *  stored one can hold it). Null when the adjustment can be spent. */
export function yearAdjustmentGap(
  adjustment: Pick<
    RelocationYearAdjustment,
    "profileId" | "budgetColumn" | "monthlyExpenses"
  >,
  profiles: readonly { id: number }[],
): YearAdjustmentGap | null {
  const budget = yearAdjustmentBudget(adjustment);
  if (!budget) return adjustment.monthlyExpenses < 0 ? "negative-amount" : null;
  if (!profiles.some((p) => p.id === budget.profileId)) return "profile-gone";
  return budget.column == null ? "no-column" : null;
}
