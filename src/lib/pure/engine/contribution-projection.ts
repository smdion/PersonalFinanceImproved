/**
 * The per-spec contribution formula, shared by individual-accounts/contributions.ts (prorated)
 * and contribution-routing.ts (full-year).
 */
import type { ContributionSpec } from "./types/contribution-spec";
import { safeDivide } from "../../utils/math";
import {
  buildCategoryRecord,
  getAccountTypeConfig,
} from "../../config/account-types";

interface ProjectSpecAmountParams {
  projectedSalary: number;
  /** Salary the growth factor is measured against — `currentSalary` in
   *  individual-accounts/contributions.ts, `baseSalary` in contribution-routing.ts. */
  salaryBase: number;
  limitGrowthFactor: number;
  /** Each person's pay this year and in the base year, when the household
   *  tracks them: a person's fixed saving scales with their own pay. */
  personPay?: {
    projected: ReadonlyMap<number, number>;
    base: Readonly<Record<number, number>>;
  };
  /** Year-fraction proration. Defaults to 1 (full year) — contribution-routing.ts's
   *  routeFromSpecs doesn't prorate; individual-accounts/contributions.ts always passes
   *  its own proRate explicitly. */
  proRate?: number;
}

/** Year 0's cut to a spec's pro-rated amount: the months' share less what's left
 *  (`yearZero.left`, or an over-limit row's max(0, capped − configured × elapsed));
 *  negative when more is left than the months give. */
export function yearZeroCut(
  spec: Pick<ContributionSpec, "baseAnnual" | "yearZero" | "configuredAnnual">,
  proRate: number,
): number {
  const left =
    spec.yearZero?.left ??
    (spec.configuredAnnual === undefined
      ? spec.baseAnnual * proRate
      : Math.max(0, spec.baseAnnual - spec.configuredAnnual * (1 - proRate)));
  return spec.baseAnnual * proRate - left;
}

/** Year 0's employer match: each spec's share of the year (the months' share), and each
 *  category's factor, its months' share less each spec's employer share of the gap. */
export function yearZeroMatchShares(
  specs: readonly Pick<
    ContributionSpec,
    "category" | "employerShare" | "yearZero"
  >[],
  proRate: number,
) {
  const share = (_spec: Pick<ContributionSpec, "yearZero">) => proRate;
  const factor = buildCategoryRecord(() => proRate);
  for (const s of specs)
    if (s.employerShare)
      factor[s.category] -= s.employerShare * (proRate - share(s));
  return { share, factor };
}

/**
 * A contribution spec's raw dollar amount for the year, unrounded: callers round where needed
 * (contribution-routing.ts's Roth-fraction ratio needs the raw float).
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
  const proRate = params.proRate ?? 1;
  if (spec.method === "percent_of_salary") {
    return params.projectedSalary * spec.salaryFraction * spec.value * proRate;
  }
  if (spec.contributionScaling === "fixed_amount") {
    // Fixed-amount specs use limit growth only — independent of salary changes
    return spec.baseAnnual * params.limitGrowthFactor * proRate;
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
    return spec.baseAnnual * salaryGrowthFactor * proRate;
  }
  return spec.baseAnnual * params.limitGrowthFactor * proRate;
}
