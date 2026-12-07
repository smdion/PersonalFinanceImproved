/** The Budget Profile and column a relocation year adjustment spends. */
import type {
  RelocationYearAdjustment,
  YearAdjustmentBudget,
} from "@/lib/pure/retirement/relocation.types";

/** The profile and column an adjustment names, or null for a typed amount. */
export function yearAdjustmentBudget(
  adjustment: Pick<RelocationYearAdjustment, "budget">,
): YearAdjustmentBudget | null {
  return adjustment.budget ?? null;
}
