/** The money a projection row's tooltips show, part by part. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";
import { colEngineTaxType, colKeyParts } from "./projection-columns";

/** One part of the money a row shows, in slice shape. */
export type ShownPart = Pick<
  EngineYearProjection["sliceTotals"][number],
  "category" | "taxType" | "balance" | "growth" | "withdrawal"
>;

/** The account rows a row lists: the filtered person's, or every row. */
export function rowsShown(
  yearRow: EngineYearProjection,
  personFilter: ProjectionState["personFilter"],
): EngineYearProjection["individualAccountBalances"] {
  const rows = yearRow.individualAccountBalances;
  if (personFilter === "all") return rows;
  return rows.filter((ia) => ia.ownerPersonId === personFilter);
}

/** The parts a row shows: under a person filter, that person's account
 *  rows; else every slice of the year (or of its parent), with or without
 *  accounts entered. */
export function partsShown(
  yearRow: EngineYearProjection,
  personFilter: ProjectionState["personFilter"],
): ShownPart[] {
  if (personFilter === "all") return yearRow.sliceTotals;
  return rowsShown(yearRow, personFilter).map((ia) => ({
    category: ia.category,
    taxType: ia.taxType,
    balance: ia.balance,
    growth: ia.growth,
    withdrawal: ia.draw ? ia.draw.withdrawal : 0,
  }));
}

/** Whether an account row sits in a balance column: the column's account
 *  type, and its tax type when the column names one. */
export function inColumn(
  colKey: string,
): (part: Pick<ShownPart, "category" | "taxType">) => boolean {
  const { category } = colKeyParts(colKey);
  const taxType = colEngineTaxType(colKey);
  return (part) =>
    part.category === category && (taxType == null || part.taxType === taxType);
}

/** One figure summed over the parts a row shows; `keep` narrows them. */
export function shownTotal(
  yearRow: EngineYearProjection,
  personFilter: ProjectionState["personFilter"],
  field: "balance" | "growth" | "withdrawal",
  keep: (part: ShownPart) => boolean = () => true,
): number {
  return partsShown(yearRow, personFilter)
    .filter(keep)
    .reduce((sum, part) => sum + part[field], 0);
}
