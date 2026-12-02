/** The money a projection row's tooltips show, part by part. */
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";
import { colKeyParts } from "./projection-columns";
import { categorySide } from "@/lib/pure/accounts/category-side";
import { bookedTaxType } from "@/lib/config/tax-treatment-buckets";
import { ownSaving } from "../own-saving";

/** One part of the money a row shows, in slice shape. */
export type ShownPart = Pick<
  EngineYearProjection["sliceTotals"][number],
  | "category"
  | "taxType"
  | "balance"
  | "contribution"
  | "rampContribution"
  | "employerMatch"
  | "growth"
  | "withdrawal"
>;

/** Whether money in a part owned by `ownerPersonId` shows: all of it with
 *  no person filter, else only the person's. A part with no single owner
 *  (a joint part) shows only with no filter. */
function ownerShown(
  personFilter: ProjectionState["personFilter"],
  ownerPersonId: number | undefined,
): boolean {
  return personFilter === "all" || ownerPersonId === personFilter;
}

/** The account rows a row lists: the filtered person's, or every row. */
export function rowsShown(
  yearRow: EngineYearProjection,
  personFilter: ProjectionState["personFilter"],
): EngineYearProjection["individualAccountBalances"] {
  return yearRow.individualAccountBalances.filter((ia) =>
    ownerShown(personFilter, ia.ownerPersonId),
  );
}

/** A spec's owners as the engine gives them (specOwners): null when its
 *  stretches pay different owners; absent when the engine has no spec. */
type SpecOwners = { accountOwnerPersonIds?: number[] | null };

/** The contribution specs a row lists, by the owners of the parts each pays
 *  (not who set it up), under rowsShown's rule: under a person only when
 *  that person is its one owner; any other spec only with no filter. */
export function specsShown<S extends SpecOwners>(
  specs: readonly S[],
  personFilter: ProjectionState["personFilter"],
): S[] {
  return specs.filter((sp) => {
    const owners = sp.accountOwnerPersonIds;
    return ownerShown(
      personFilter,
      owners?.length === 1 ? owners[0] : undefined,
    );
  });
}

/** Whether a spec that may pay the person's parts lists under no single
 *  person: one split over several owners' parts that include theirs, or an
 *  unsettled one. Its saving can show in the person's rows. */
export function paysSharedPart(
  specs: readonly SpecOwners[],
  personId: number,
): boolean {
  return specs.some((sp) => {
    const owners = sp.accountOwnerPersonIds;
    if (owners === null) return true;
    return owners != null && owners.length > 1 && owners.includes(personId);
  });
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
    rampContribution: ia.rampContribution,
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

/** What the parts a row shows took in: own saving (ownSaving, the ramp
 *  apart) and match. `keep` narrows them to a column (inTaxBucket, a
 *  category); with none it is the row's Total. */
export function moneyInShown(
  yearRow: EngineYearProjection,
  personFilter: ProjectionState["personFilter"],
  keep: (part: ShownPart) => boolean = () => true,
): { saving: number; match: number } {
  const parts = partsShown(yearRow, personFilter).filter(keep);
  return {
    saving: parts.reduce((sum, part) => sum + ownSaving(part), 0),
    match: parts.reduce((sum, part) => sum + part.employerMatch, 0),
  };
}

/** One figure summed over the parts a row shows; `keep` narrows them. */
export function shownTotal(
  yearRow: EngineYearProjection,
  personFilter: ProjectionState["personFilter"],
  field: Exclude<keyof ShownPart, "category" | "taxType" | "rampContribution">,
  keep: (part: ShownPart) => boolean = () => true,
): number {
  return partsShown(yearRow, personFilter)
    .filter(keep)
    .reduce((sum, part) => sum + part[field], 0);
}
