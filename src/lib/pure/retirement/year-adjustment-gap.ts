/** Why a relocation year adjustment naming a Budget Profile can't be spent. */
import type { RelocationYearAdjustment } from "@/lib/pure/retirement/relocation.types";

export type YearAdjustmentGap = "profile-gone" | "no-column";

/** A gone profile first, then a missing column; null when the adjustment can be spent (or is typed). */
export function yearAdjustmentGap(
  adjustment: Pick<RelocationYearAdjustment, "profileId" | "budgetColumn">,
  profiles: readonly { id: number }[],
): YearAdjustmentGap | null {
  if (adjustment.profileId == null) return null;
  if (!profiles.some((p) => p.id === adjustment.profileId))
    return "profile-gone";
  return adjustment.budgetColumn == null ? "no-column" : null;
}
