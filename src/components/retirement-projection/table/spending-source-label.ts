/** The budget line a year's tooltip shows: where the year's spending comes from. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";
import { RATE_SPENDING_SOURCE_LABEL } from "@/lib/config/display-labels";

/** The rate, the year's set figure (with its note when typed for this year), else the budget
 *  profile and column; none without a profile. */
export function spendingSourceLabel(
  source: EngineYearProjection["spendingSource"],
  expenseOverride: number | undefined,
  budgetProfileId: number | undefined,
  budgetProfileSummaries: ProjectionState["budgetProfileSummaries"],
  budgetColumn: number | undefined,
  notes: string | null | undefined,
): string | undefined {
  if (source === "rate") return RATE_SPENDING_SOURCE_LABEL;
  const note = source === "typed" && notes ? ` (${notes})` : "";
  if (expenseOverride != null) return `Set for this year${note}`;
  const profile = budgetProfileSummaries?.find((p) => p.id === budgetProfileId);
  if (!profile) return undefined;
  const column =
    budgetColumn != null ? profile.columnLabels[budgetColumn] : undefined;
  return `${profile.name}${column ? ` (${column})` : ""}${note}`;
}
