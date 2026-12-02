/** A working-year row's contribution cell for one tax type: what the parts
 *  the row shows in that bucket took in, and the cell's tooltip. */
import type { EngineAccumulationYear } from "@/lib/pure/engine/types";
import { getDisplayConfig } from "@/lib/config/account-types";
import { taxTypeLabel } from "@/lib/config/display-labels";
import type { ProjectionState } from "../projection-table-types";
import type { TooltipLineItem } from "../types";
import { catDisplayLabel } from "../projection-display";
import { ownSaving } from "../own-saving";
import { itemTaxType, proRateMonths } from "./projection-columns";
import { ownerAccountLabel } from "./account-notes";
import { filterSpecsForBucket } from "./bucket-slots";
import { annualShown } from "./contribution-total.model";
import {
  inTaxBucket,
  moneyInShown,
  partsShown,
  rowsShown,
  specsShown,
} from "./parts-shown.model";

type TaxBucket = "preTax" | "taxFree" | "hsa" | "afterTax";

/** The cell's money, as the row's Total counts it, and its tooltip lines. */
export type TaxTypeContributionShown = {
  /** Own saving (ownSaving: the ramp apart). */
  saving: number;
  match: number;
  /** One line per account row in the bucket that took money in; by part
   *  when the year lists no rows. Deflated. */
  items: TooltipLineItem[];
  /** A full year of the specs paying the shown parts (annualShown). */
  annual: number | undefined;
};

/** What an account type's employer money is called: the sub-type's word
 *  (an ESPP's "disc.") when the shown specs bringing it in (specsShown)
 *  share one sub-type, else the account type's. A part names no sub-type. */
function employerMoneyLabel(
  category: string,
  specs: NonNullable<ProjectionState["contribSpecs"]>,
  personFilter: ProjectionState["personFilter"],
): string {
  const subTypes = new Set(
    specsShown(specs, personFilter)
      .filter((sp) => sp.category === category && (sp.matchAnnual ?? 0) > 0)
      .map((sp) => (sp.name !== category ? sp.name : undefined)),
  );
  const [only] = subTypes;
  return getDisplayConfig(category, subTypes.size === 1 ? only : undefined)
    .employerMatchLabel;
}

/** One tax type's contribution cell: the parts the row shows (partsShown)
 *  in the bucket their tax type books to (inTaxBucket), as the balance
 *  cells and the Total read them. */
export function taxTypeContributionShown(
  yearRow: EngineAccumulationYear,
  personFilter: ProjectionState["personFilter"],
  bucket: TaxBucket,
  contributionSpecs: ProjectionState["contribSpecs"],
  deflate: ProjectionState["deflate"],
): TaxTypeContributionShown {
  const inBucket = inTaxBucket(bucket);
  const rows = rowsShown(yearRow, personFilter).filter(inBucket);
  const lines =
    rows.length > 0
      ? rows.map((ia) => ({ label: ownerAccountLabel(ia), part: ia }))
      : partsShown(yearRow, personFilter)
          .filter(inBucket)
          .map((part) => ({
            label: catDisplayLabel[part.category] ?? part.category,
            part,
          }));
  const items = lines
    .filter(({ part }) => ownSaving(part) > 0 || part.employerMatch > 0)
    .map(({ label, part }) => ({
      label,
      amount: deflate(ownSaving(part), yearRow.year),
      taxType: itemTaxType(part.category, part.taxType),
      match:
        part.employerMatch > 0
          ? deflate(part.employerMatch, yearRow.year)
          : undefined,
      matchLabel: employerMoneyLabel(
        part.category,
        contributionSpecs ?? [],
        personFilter,
      ),
    }));
  return {
    ...moneyInShown(yearRow, personFilter, inBucket),
    items,
    annual: annualShown(
      filterSpecsForBucket(contributionSpecs ?? [], bucket),
      personFilter,
    ),
  };
}

/** One tax type's contribution tooltip; none when no part took money in. */
export function taxTypeContributionTooltip(
  shown: TaxTypeContributionShown,
  bucket: TaxBucket,
  yearRow: EngineAccumulationYear,
  deflate: ProjectionState["deflate"],
  renderTooltip: ProjectionState["renderTooltip"],
) {
  const { saving, match, items, annual } = shown;
  if (items.length === 0) return undefined;
  return renderTooltip({
    kind: "money",
    header: `${taxTypeLabel(bucket)} Contributions`,
    items,
    total:
      items.length > 1
        ? {
            label: "Total",
            amount: deflate(saving, yearRow.year),
            match: match > 0 ? deflate(match, yearRow.year) : undefined,
          }
        : undefined,
    proRate:
      yearRow.proRateFraction != null && annual !== undefined && annual > 0
        ? {
            months: proRateMonths(yearRow.proRateFraction),
            annualAmount: deflate(annual, yearRow.year),
            proRatedAmount: deflate(saving, yearRow.year),
          }
        : undefined,
  });
}
