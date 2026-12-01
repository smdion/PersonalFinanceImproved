/**
 * The per-spec contribution formula, read by spec-routing.ts's capSpecs (full-year), and
 * year 0's cut.
 */
import type { ContributionSpec } from "./types/contribution-spec";
import { safeDivide } from "../../utils/math";
import {
  type AccountCategory,
  getAccountTypeConfig,
} from "../../config/account-types";

interface ProjectSpecAmountParams {
  projectedSalary: number;
  /** Salary the growth factor is measured against (the base year's). */
  salaryBase: number;
  limitGrowthFactor: number;
  /** Each person's pay this year and in the base year, when the household
   *  tracks them: a person's fixed saving scales with their own pay. */
  personPay?: {
    projected: ReadonlyMap<number, number>;
    base: Readonly<Record<number, number>>;
  };
}

/** A spec's part of `year` by its job's checks (its `partYear` entry for that year), if any. */
export const partYearOf = (
  spec: Pick<ContributionSpec, "partYear">,
  year: number,
) => spec.partYear?.[year];

/** Year 0's cut to a spec's pro-rated amount: the months' share less what's left (its part's
 *  left or share of its checks; with no job's schedule, an over-limit row's max(0, capped −
 *  configured × elapsed)); negative when more is left than the months give. */
export function partYearCut(
  spec: Pick<ContributionSpec, "baseAnnual" | "partYear" | "configuredAnnual">,
  proRate: number,
  year: number,
): number {
  const part = partYearOf(spec, year);
  const left =
    part?.left ??
    (part
      ? spec.baseAnnual * part.share
      : spec.configuredAnnual === undefined
        ? spec.baseAnnual * proRate
        : Math.max(0, spec.baseAnnual - spec.configuredAnnual * (1 - proRate)));
  return spec.baseAnnual * proRate - left;
}

/** Each spec's cut (`partYearCut`) in spec order, as the year's slots and its account parts both
 *  take it; 0 for every spec in a whole year (`year` null). */
export const partYearCuts = (
  specs: readonly Parameters<typeof partYearCut>[0][],
  proRate: number,
  year: number | null,
) =>
  specs.map((spec) => (year === null ? 0 : partYearCut(spec, proRate, year)));

type MatchSpec = Pick<
  ContributionSpec,
  "category" | "employerShare" | "partYear"
>;

/** A year's employer match. A spec's share: in a part year its checks (as its contribution's),
 *  else the months'. A category's factor: its months' share less each spec's employer share ×
 *  (months' share − its share). A spec's weight in it: employer share × share ÷ factor. */
export function partYearMatchShares(
  specs: readonly MatchSpec[],
  proRate: number,
  year: number,
) {
  const share = (spec: Pick<ContributionSpec, "partYear">) =>
    partYearOf(spec, year)?.share ?? proRate;
  const factors = new Map<AccountCategory, number>();
  const factor = (category: AccountCategory) =>
    factors.get(category) ?? proRate;
  for (const s of specs)
    if (s.employerShare)
      factors.set(
        s.category,
        factor(s.category) - s.employerShare * (proRate - share(s)),
      );
  // A category whose shares all equal the months' keeps each spec's employer share exactly.
  const differs = new Set(
    specs.filter((s) => share(s) !== proRate).map((s) => s.category),
  );
  const weight = (spec: MatchSpec) =>
    spec.employerShare && differs.has(spec.category)
      ? spec.employerShare * safeDivide(share(spec), factor(spec.category), 0)
      : spec.employerShare;
  return { share, factor, weight };
}

/**
 * A contribution spec's full-year dollar amount, unrounded (spec-routing.ts's capSpecs rounds
 * each spec's amount to the cent).
 */
export function projectSpecAmount(
  spec: Pick<
    ContributionSpec,
    | "method"
    | "salaryFraction"
    | "value"
    | "contributionScaling"
    | "baseAnnual"
    | "category"
    | "personId"
  >,
  params: ProjectSpecAmountParams,
): number {
  if (spec.method === "percent_of_salary") {
    return params.projectedSalary * spec.salaryFraction * spec.value;
  }
  if (spec.contributionScaling === "fixed_amount") {
    // Fixed-amount specs use limit growth only — independent of salary changes
    return spec.baseAnnual * params.limitGrowthFactor;
  }
  if (getAccountTypeConfig(spec.category).fixedContribScalesWithSalary) {
    const ownBase =
      spec.personId != null ? params.personPay?.base[spec.personId] : undefined;
    const salaryGrowthFactor = ownBase
      ? safeDivide(
          params.personPay!.projected.get(spec.personId!) ?? 0,
          ownBase,
          1,
        )
      : safeDivide(params.projectedSalary, params.salaryBase, 1);
    return spec.baseAnnual * salaryGrowthFactor;
  }
  return spec.baseAnnual * params.limitGrowthFactor;
}
