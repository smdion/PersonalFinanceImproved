/**
 * The per-spec contribution formula, shared by individual-accounts/contributions.ts (prorated)
 * and spec-routing.ts's capSpecs (full-year).
 */
import type { ContributionSpec } from "./types/contribution-spec";
import { safeDivide } from "../../utils/math";
import {
  type AccountCategory,
  getAccountTypeConfig,
} from "../../config/account-types";

interface ProjectSpecAmountParams {
  projectedSalary: number;
  /** Salary the growth factor is measured against — `currentSalary` in
   *  individual-accounts/contributions.ts, `salaryBase` in spec-routing.ts's capSpecs. */
  salaryBase: number;
  limitGrowthFactor: number;
  /** Each person's pay this year and in the base year, when the household
   *  tracks them: a person's fixed saving scales with their own pay. */
  personPay?: {
    projected: ReadonlyMap<number, number>;
    base: Readonly<Record<number, number>>;
  };
  /** Year-fraction proration. Defaults to 1 (full year) — spec-routing.ts's
   *  capSpecs doesn't prorate; individual-accounts/contributions.ts always passes
   *  its own proRate explicitly. */
  proRate?: number;
}

/** Year 0's cut to a spec's pro-rated amount: the months' share less what's left (`yearZero`'s
 *  left or share of its checks; with no job's schedule, an over-limit row's max(0, capped −
 *  configured × elapsed)); negative when more is left than the months give. */
export function yearZeroCut(
  spec: Pick<ContributionSpec, "baseAnnual" | "yearZero" | "configuredAnnual">,
  proRate: number,
): number {
  const left =
    spec.yearZero?.left ??
    (spec.yearZero
      ? spec.baseAnnual * spec.yearZero.share
      : spec.configuredAnnual === undefined
        ? spec.baseAnnual * proRate
        : Math.max(0, spec.baseAnnual - spec.configuredAnnual * (1 - proRate)));
  return spec.baseAnnual * proRate - left;
}

type MatchSpec = Pick<
  ContributionSpec,
  "category" | "employerShare" | "yearZero"
>;

/** A year's employer match. A spec's share: in year 0 its checks left (as its contribution's),
 *  else the months'. A category's factor: its months' share less each spec's employer share ×
 *  (months' share − its share). A spec's weight in it: employer share × share ÷ factor. */
export function yearZeroMatchShares(
  specs: readonly MatchSpec[],
  proRate: number,
  isYearZero: boolean,
) {
  const share = (spec: Pick<ContributionSpec, "yearZero">) =>
    isYearZero ? (spec.yearZero?.share ?? proRate) : proRate;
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
 * A contribution spec's raw dollar amount for the year, unrounded: callers round where needed
 * (spec-routing.ts's capSpecs rounds each spec's amount to the cent).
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
