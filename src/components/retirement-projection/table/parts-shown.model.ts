/** The money a projection row's tooltips show, part by part. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";

/** One part of the money a row shows, in slice shape. */
export type ShownPart = Pick<
  EngineYearProjection["sliceTotals"][number],
  "category" | "taxType" | "balance" | "growth" | "withdrawal"
>;

/** The parts a row shows: under a person filter, that person's account
 *  rows; else every slice of the year (or of its parent), with or without
 *  accounts entered. */
export function partsShown(
  yearRow: EngineYearProjection,
  person: ProjectionState["personFilter"] | undefined,
): ShownPart[] {
  if (person === undefined) return yearRow.sliceTotals;
  return yearRow.individualAccountBalances
    .filter((ia) => ia.ownerPersonId === person)
    .map((ia) => ({
      category: ia.category,
      taxType: ia.taxType,
      balance: ia.balance,
      growth: ia.growth,
      withdrawal: ia.draw ? ia.draw.withdrawal : 0,
    }));
}

/** One figure summed over the parts a row shows; `keep` narrows them. */
export function shownTotal(
  yearRow: EngineYearProjection,
  person: ProjectionState["personFilter"] | undefined,
  field: "balance" | "growth" | "withdrawal",
  keep: (part: ShownPart) => boolean = () => true,
): number {
  return partsShown(yearRow, person)
    .filter(keep)
    .reduce((sum, part) => sum + part[field], 0);
}
