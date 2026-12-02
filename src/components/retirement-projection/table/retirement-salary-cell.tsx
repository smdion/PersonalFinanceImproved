/** A retirement year's salary cell in the projection table. */
import React from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { RETIREMENT_SALARY_TOOLTIP } from "@/lib/config/display-labels";
import { formatCurrency } from "@/lib/utils/format";
import type { EngineDecumulationYear } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";

/** The cell's work pay (the filtered person's part), or why it shows none. */
type WorkPayShown =
  { kind: "pay"; amount: number } | { kind: "none" | "notByPerson" };

/** A split year's work pay as the filter sees it: a person's own part, never
 *  the household's total; someone not in `byPerson` had no work months. */
function workPayShown(
  workPay: EngineDecumulationYear["workPay"],
  personFilter: ProjectionState["personFilter"],
): WorkPayShown {
  if (!workPay) return { kind: "none" };
  if (personFilter === "all") return { kind: "pay", amount: workPay.total };
  if (!workPay.byPerson) return { kind: "notByPerson" };
  const part = workPay.byPerson[personFilter];
  return part === undefined ? { kind: "none" } : { kind: "pay", amount: part };
}

type RetirementSalaryCellProps = {
  yearRow: Pick<EngineDecumulationYear, "year" | "workPay">;
  state: Pick<ProjectionState, "personFilter" | "deflate">;
};

export function RetirementSalaryCell({
  yearRow,
  state,
}: RetirementSalaryCellProps) {
  const shown = workPayShown(yearRow.workPay, state.personFilter);
  if (shown.kind !== "pay")
    return (
      <Tooltip content={RETIREMENT_SALARY_TOOLTIP[shown.kind]} side="top">
        <td className="text-faint px-2 py-1.5 text-right">---</td>
      </Tooltip>
    );
  return (
    <Tooltip content={RETIREMENT_SALARY_TOOLTIP.workPay} side="top">
      <td className="text-muted px-2 py-1.5 text-right">
        {formatCurrency(state.deflate(shown.amount, yearRow.year))}
      </td>
    </Tooltip>
  );
}
