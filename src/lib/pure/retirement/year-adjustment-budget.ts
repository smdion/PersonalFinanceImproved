/** The Budget Profile and column a relocation year adjustment spends. */
import type { RelocationYearAdjustment } from "@/lib/pure/retirement/relocation.types";

/** A year adjustment's Budget Profile and its column; column null when it names none. */
export type YearAdjustmentBudget = { profileId: number; column: number | null };

/** The profile and column an adjustment names, or null for a typed amount. A column
 *  with no profile names nothing and is not read. */
export function yearAdjustmentBudget(
  adjustment: Pick<RelocationYearAdjustment, "profileId" | "budgetColumn">,
): YearAdjustmentBudget | null {
  if (adjustment.profileId == null) return null;
  return {
    profileId: adjustment.profileId,
    column: adjustment.budgetColumn ?? null,
  };
}
