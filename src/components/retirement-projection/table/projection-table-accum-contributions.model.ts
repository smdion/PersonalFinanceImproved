/** The accumulation row's contribution columns: each category's and the
 *  overflow account's tooltip. */
import type { AccountCategory } from "@/lib/config/account-types";
import type {
  AccumulationSlot,
  EngineAccumulationYear,
} from "@/lib/pure/engine/types";
import type { ProjectionState } from "../projection-table-types";
import type { TooltipLineItem } from "../types";
import {
  getAccountTypeConfig,
  getDisplayConfig,
} from "@/lib/config/account-types";
import {
  itemTaxType,
  matchFracOf,
  proRateMonths,
  specFrac,
} from "./projection-columns";
import { safeDivide, sumBy } from "@/lib/utils/math";
import { ownContributionLabel } from "@/lib/config/display-labels";
import { specsShown } from "./parts-shown.model";
import { annualShown } from "./contribution-total.model";

/** One account category's contribution tooltip, per contributing account. */
export function categoryContributionTooltip(
  catSpecs: NonNullable<ProjectionState["contribSpecs"]>,
  personFilter: ProjectionState["personFilter"],
  specTotal: number,
  rawEmp: number,
  deflate: ProjectionState["deflate"],
  yearRow: EngineAccumulationYear,
  cat: AccountCategory,
  rawMatch: number,
  personFilterName: ProjectionState["personFilterName"],
  emp: number,
  match: number,
  renderTooltip: ProjectionState["renderTooltip"],
  catLabel: string,
  slot: AccumulationSlot | undefined,
) {
  const items: TooltipLineItem[] =
    catSpecs.length > 1
      ? specsShown(catSpecs, personFilter).map((sp) => {
          const frac = specFrac({
            baseAnnual: sp.baseAnnual || 0,
            specTotal,
            specCount: catSpecs.length,
          });
          const personEmp = rawEmp * frac;
          const label = sp.ownerName ? `${sp.ownerName} (${sp.name})` : sp.name;
          const matchTotal = sumBy(catSpecs, (s2p) => s2p.matchAnnual ?? 0);
          const mFrac = matchFracOf({
            matchAnnual: sp.matchAnnual ?? 0,
            allMatchAnnual: matchTotal,
          });
          return {
            label,
            amount: deflate(personEmp, yearRow.year),
            taxType: itemTaxType(cat, sp.taxTreatment),
            match:
              (sp.matchAnnual ?? 0) > 0
                ? deflate(rawMatch * mFrac, yearRow.year)
                : undefined,
            matchLabel: getDisplayConfig(
              cat,
              sp.name !== cat ? sp.name : undefined,
            ).employerMatchLabel,
          };
        })
      : [
          {
            label:
              catSpecs[0]?.ownerName ??
              (personFilter !== "all"
                ? personFilterName
                : ownContributionLabel(getAccountTypeConfig(cat))),
            amount: deflate(emp, yearRow.year),
            taxType: itemTaxType(cat, catSpecs[0]?.taxTreatment),
            match: match > 0 ? deflate(match, yearRow.year) : undefined,
            matchLabel: getDisplayConfig(
              cat,
              catSpecs[0]?.name !== cat ? catSpecs[0]?.name : undefined,
            ).employerMatchLabel,
          },
        ];
  const annual = annualShown(catSpecs, personFilter);
  return renderTooltip({
    kind: "money",
    header: `${catLabel} Contributions`,
    items,
    taxSplit:
      getAccountTypeConfig(cat).supportsRothSplit &&
      slot &&
      (slot.rothContrib > 0 || slot.traditionalContrib > 0)
        ? {
            traditional: deflate(slot.traditionalContrib, yearRow.year),
            roth: deflate(slot.rothContrib, yearRow.year),
          }
        : undefined,
    rateCeiling:
      yearRow.rateCeilingScale != null &&
      yearRow.rateCeilingScale < 1 &&
      yearRow.rateCeilingScale > 0
        ? {
            uncapped: deflate(
              safeDivide(emp, yearRow.rateCeilingScale),
              yearRow.year,
            ),
            capped: deflate(emp, yearRow.year),
            pct: 1 - yearRow.rateCeilingScale,
          }
        : undefined,
    irsLimit: slot
      ? {
          category: catLabel,
          limit: deflate(slot.irsLimit, yearRow.year),
          used: deflate(emp, yearRow.year),
        }
      : undefined,
    proRate:
      yearRow.proRateFraction != null && annual !== undefined
        ? {
            months: proRateMonths(yearRow.proRateFraction),
            annualAmount: deflate(annual, yearRow.year),
            proRatedAmount: deflate(emp, yearRow.year),
          }
        : undefined,
  });
}

/** The overflow account's contribution tooltip, per contributing account
 *  shown (specsShown), its money shared among them; one line when a shared
 *  spec pays the shown parts (annualShown). */
export function overflowContributionTooltip(
  ofSpecs: NonNullable<ProjectionState["contribSpecs"]>,
  personFilter: ProjectionState["personFilter"],
  ofEmp: number,
  ofMatch: number,
  deflate: ProjectionState["deflate"],
  yearRow: EngineAccumulationYear,
  ofCat: AccountCategory,
  renderTooltip: ProjectionState["renderTooltip"],
  ofLabel: string,
) {
  const shown = specsShown(ofSpecs, personFilter);
  const ofAnnual = annualShown(ofSpecs, personFilter);
  const allMatchAnnual = shown.reduce((s, sp) => s + (sp.matchAnnual ?? 0), 0);
  const shownSpecTotal = shown.reduce((s, sp) => s + (sp.baseAnnual || 0), 0);
  const items: TooltipLineItem[] =
    shown.length > 0 && ofAnnual !== undefined
      ? shown.map((sp) => {
          const frac = specFrac({
            baseAnnual: sp.baseAnnual || 0,
            specTotal: shownSpecTotal,
            specCount: shown.length,
          });
          const label = sp.ownerName ? `${sp.ownerName} (${sp.name})` : sp.name;
          const personOf = ofEmp * frac;
          const mFrac = matchFracOf({
            matchAnnual: sp.matchAnnual ?? 0,
            allMatchAnnual,
          });
          const spMatch = ofMatch * mFrac;
          return {
            label,
            amount: deflate(personOf, yearRow.year),
            match: spMatch > 0 ? deflate(spMatch, yearRow.year) : undefined,
            matchLabel: getDisplayConfig(
              ofCat,
              sp.name !== ofCat ? sp.name : undefined,
            ).employerMatchLabel,
          };
        })
      : [
          {
            label: ownContributionLabel(getAccountTypeConfig(ofCat)),
            amount: deflate(ofEmp, yearRow.year),
            match: ofMatch > 0 ? deflate(ofMatch, yearRow.year) : undefined,
            matchLabel: getDisplayConfig(ofCat).employerMatchLabel,
          },
        ];
  return renderTooltip({
    kind: "money",
    header: `${ofLabel} Contributions`,
    items,
    rateCeiling:
      yearRow.rateCeilingScale != null &&
      yearRow.rateCeilingScale > 0 &&
      yearRow.rateCeilingScale < 1
        ? {
            uncapped: deflate(ofEmp / yearRow.rateCeilingScale, yearRow.year),
            capped: deflate(ofEmp, yearRow.year),
            pct: 1 - yearRow.rateCeilingScale,
          }
        : undefined,
    proRate:
      yearRow.proRateFraction != null && ofAnnual !== undefined && ofAnnual > 0
        ? {
            months: proRateMonths(yearRow.proRateFraction),
            annualAmount: deflate(ofAnnual, yearRow.year),
            proRatedAmount: deflate(ofEmp, yearRow.year),
          }
        : undefined,
  });
}
