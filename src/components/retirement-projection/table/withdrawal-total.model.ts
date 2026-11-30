/** The withdrawal total a retirement-year row shows: the shown draw, its
 *  cell's figure and colour, and the household facts named beside it. */
import type { EngineDecumulationYear } from "@/lib/pure/engine/types";
import { HOUSEHOLD_DRAW_NOTE } from "@/lib/config/display-labels";
import { formatCurrency } from "@/lib/utils/format";
import type { ProjectionState } from "../projection-table-types";
import type { TooltipData } from "../types";
import { isDepleted } from "../projection-display";
import { shownTotal } from "./parts-shown.model";

/** What a retirement year's withdrawal total shows: the filtered person's
 *  draws (partsShown), or the year's total with no filter. */
export function withdrawalShown(
  yearRow: EngineDecumulationYear,
  personFilter: ProjectionState["personFilter"],
): number {
  if (personFilter === "all") return yearRow.totalWithdrawal;
  return shownTotal(yearRow, personFilter, "withdrawal");
}

/** The lump sums a row's withdrawal cells net against the shown draw: all
 *  of the year's with no filter, none under a person filter (a lump sum
 *  has no per-person figure). The tooltips list them all. */
export function lumpSumsShown(
  yearLumpSums: EngineDecumulationYear["config"]["lumpSums"],
  personFilter: ProjectionState["personFilter"],
): EngineDecumulationYear["config"]["lumpSums"] {
  return personFilter === "all" ? yearLumpSums : [];
}

/** Whether the household drew less than its target this year: a household
 *  fact under a person filter too. */
function householdShort(yearRow: EngineDecumulationYear): boolean {
  return (
    yearRow.totalWithdrawal > 0 &&
    yearRow.totalWithdrawal < yearRow.targetWithdrawal
  );
}

/** Whether the money ran out while the year still had spending to meet. */
function depletedWithNeed(yearRow: EngineDecumulationYear): boolean {
  return isDepleted(yearRow.retirementBalance) && yearRow.projectedExpenses > 0;
}

/** The withdrawal total's figure: the shown draw (withdrawalShown) net of
 *  lump sums, or depleted. */
export function totalWithdrawalText(
  deflate: ProjectionState["deflate"],
  totalLumpSum: number,
  drawn: number,
  yearRow: EngineDecumulationYear,
) {
  const net = deflate(totalLumpSum - drawn, yearRow.year);
  if (totalLumpSum > 0 && drawn > 0) {
    return net >= 0
      ? `+${formatCurrency(net)}`
      : `-${formatCurrency(Math.abs(net))}`;
  }
  if (totalLumpSum > 0) {
    return `+${formatCurrency(deflate(totalLumpSum, yearRow.year))}`;
  }
  if (drawn > 0) {
    return `-${formatCurrency(deflate(drawn, yearRow.year))}`;
  }
  return depletedWithNeed(yearRow) ? "depleted" : "---";
}

/** The withdrawal total cell's colour: green when lump sums outweigh the
 *  shown draw, amber while the household is short of its target, red for a
 *  draw, else depleted or muted. */
export function totalWithdrawalColor(
  totalLumpSum: number,
  drawn: number,
  yearRow: EngineDecumulationYear,
): string {
  if (totalLumpSum > 0 && totalLumpSum > drawn) return "text-green-600";
  if (drawn > 0) {
    return householdShort(yearRow) ? "text-amber-500" : "text-red-600";
  }
  return depletedWithNeed(yearRow) ? "text-red-400 italic" : "text-muted";
}

/** The withdrawal total tooltip's "Withdrawn" line and household note: under
 *  a person filter the person's draw, with the household's tax, shortfall
 *  and other lines (`householdLines`: any shown) named as the household's. */
export function withdrawnShown(
  yearRow: EngineDecumulationYear,
  personFilter: ProjectionState["personFilter"],
  deflate: ProjectionState["deflate"],
  householdLines: boolean,
): Pick<Extract<TooltipData, { kind: "money" }>, "withdrawals" | "meta2"> {
  const money = (amount: number) =>
    formatCurrency(deflate(amount, yearRow.year));
  const taxed = yearRow.taxCost > 0;
  if (personFilter === "all")
    return taxed
      ? {
          withdrawals: {
            amount: deflate(yearRow.totalWithdrawal, yearRow.year),
            taxCost: deflate(yearRow.taxCost, yearRow.year),
          },
        }
      : {};
  const notes = [
    ...(taxed
      ? [`${HOUSEHOLD_DRAW_NOTE.tax}: ~${money(yearRow.taxCost)}`]
      : []),
    ...(householdShort(yearRow)
      ? [
          `${HOUSEHOLD_DRAW_NOTE.short} (${money(yearRow.totalWithdrawal)} of ${money(yearRow.targetWithdrawal)})`,
        ]
      : []),
    ...(householdLines ? [HOUSEHOLD_DRAW_NOTE.others] : []),
  ];
  return {
    withdrawals: taxed
      ? {
          amount: deflate(withdrawalShown(yearRow, personFilter), yearRow.year),
        }
      : undefined,
    meta2: notes.length > 0 ? notes.join(" · ") : undefined,
  };
}
