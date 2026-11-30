/** The money a projection row's tooltips show, part by part. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";
import { colKeyParts } from "./projection-columns";
import { categorySide } from "@/lib/pure/accounts/category-side";
import { bookedTaxType } from "@/lib/config/tax-treatment-buckets";

/** One part of the money a row shows, in slice shape. */
export type ShownPart = Pick<
  EngineYearProjection["sliceTotals"][number],
  | "category"
  | "taxType"
  | "balance"
  | "contribution"
  | "employerMatch"
  | "growth"
  | "withdrawal"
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
    contribution: ia.contribution,
    employerMatch: ia.employerMatch,
    growth: ia.growth,
    withdrawal: ia.draw ? ia.draw.withdrawal : 0,
  }));
}

/** Whether a part sits in a balance column: the column's account type, and
 *  the side of it (categorySide) the engine books the part's balance to. */
export function inColumn(
  colKey: string,
): (part: Pick<ShownPart, "category" | "taxType">) => boolean {
  const { category, treatment } = colKeyParts(colKey);
  const side = treatment ?? "balance";
  return (part) =>
    part.category === category &&
    categorySide(part.category, part.taxType) === side;
}

/** Whether a part sits in a tax-type balance column: the bucket its tax
 *  type books to (bookedTaxType), as the bucket's balance counts it. */
export function inTaxBucket(
  bucket: string,
): (part: Pick<ShownPart, "category" | "taxType">) => boolean {
  return (part) => bookedTaxType(part.category, part.taxType) === bucket;
}

/** One figure summed over the parts a row shows; `keep` narrows them. */
export function shownTotal(
  yearRow: EngineYearProjection,
  personFilter: ProjectionState["personFilter"],
  field: Exclude<keyof ShownPart, "category" | "taxType">,
  keep: (part: ShownPart) => boolean = () => true,
): number {
  return partsShown(yearRow, personFilter)
    .filter(keep)
    .reduce((sum, part) => sum + part[field], 0);
}
