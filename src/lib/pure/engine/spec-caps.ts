/** One year's IRS-limit cap passes on the specs: their money as configured (`capSpecMoney`) and
 *  what the limits leave after money already in (`capAfterHeld`). */
import type { ContributionSpec } from "./types/contribution-spec";
import type { ProjectionInput } from "./types/projection-result";
import type { AccountCategory } from "../../config/account-types";
import { roundToCents } from "../../utils/math";
import {
  getAccountTypeConfig,
  isPreTaxTreatment,
  isHsaTreatment,
} from "../../config/account-types";
import {
  capContributionsByLimitGroup,
  type CappedContribution,
} from "../contributions/contribution-caps";
import type {
  CapContext,
  CapRow,
} from "../contributions/contribution-caps.types";

/** What the IRS-limit caps run on for one projected year. */
export type YearCapInput = {
  /** Limits already grown to the year; taxYear = the year (Dec-31 ages). */
  ctx: Omit<CapContext, "people">;
  people: ProjectionInput["irsLimitCaps"]["people"];
  /** The year's employer money per category — the same dollars the engine
   *  credits; each spec holds its weight of it against the limit (its
   *  `employerShare`, in year 0 by its share of the year: partYearMatchShares). */
  employerMatch: Record<AccountCategory, number>;
  employerWeight?: (spec: ContributionSpec) => number | undefined;
  /** Each person's projected pay for the year (bounds an IRA); null when
   *  the engine doesn't track pay per person. */
  wagesByPerson: ReadonlyMap<number, number> | null;
};

export type CappedSpecs = {
  /** Per spec, in spec order. */
  capped: CappedContribution[];
  groupLimits: Map<string, number>;
};

/** A spec's cap-pass row with `money` of employee money and its share of the year's employer money. */
const capRowOf = (
  spec: ContributionSpec,
  id: number,
  money: number,
  year: YearCapInput,
): CapRow => ({
  id,
  personId: spec.personId ?? null,
  accountType: spec.category,
  hsaCoverageType: spec.hsaCoverageType ?? null,
  employeeAnnual: roundToCents(money),
  employerAnnual:
    (year.employerWeight?.(spec) ?? spec.employerShare ?? 0) *
    year.employerMatch[spec.category],
  // Pre-tax and HSA payroll money is left out of W-2 wages.
  reducesCompensation:
    getAccountTypeConfig(spec.category).isPayrollDeductible &&
    (isPreTaxTreatment(spec.taxTreatment) || isHsaTreatment(spec.taxTreatment)),
});

const capContext = (year: YearCapInput): CapContext => ({
  ...year.ctx,
  people: year.people.map((p) => ({
    ...p,
    wages: year.wagesByPerson?.get(p.id) ?? null,
  })),
});

/** Cap one year's specs at their yearly money as configured (`money`, in spec order). */
export function capSpecMoney(
  specs: readonly ContributionSpec[],
  money: readonly number[],
  year: YearCapInput,
): CappedSpecs {
  const rows = specs.map((spec, i) => capRowOf(spec, i, money[i]!, year));
  const { byRow, groupLimits } = capContributionsByLimitGroup(
    rows,
    capContext(year),
  );
  return { capped: rows.map((r) => byRow.get(r.id)!), groupLimits };
}

/**
 * The part of each spec's `wanted` money (in spec order) the year's IRS limits leave after the
 * money already in (`held`, with the year's employer money): one cap pass. Held money is never cut
 * for the money wanted on top of it.
 */
export function capAfterHeld(
  specs: readonly ContributionSpec[],
  held: readonly number[],
  wanted: readonly number[],
  year: YearCapInput,
): number[] {
  const rows = specs.flatMap((spec, i) => [
    { ...capRowOf(spec, 2 * i, held[i]!, year), alreadyIn: true as const },
    { ...capRowOf(spec, 2 * i + 1, wanted[i]!, year), employerAnnual: 0 },
  ]);
  const { byRow } = capContributionsByLimitGroup(rows, capContext(year));
  return specs.map((_, i) => byRow.get(2 * i + 1)!.cappedAnnual);
}
