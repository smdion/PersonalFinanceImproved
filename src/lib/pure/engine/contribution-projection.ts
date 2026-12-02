/**
 * The per-spec contribution formula, read by spec-routing.ts's capSpecs (full-year), and
 * a part year's share, cuts and match shares (year 0's, a split retirement year's).
 */
import type { ContributionSpec } from "./types/contribution-spec";
import { safeDivide, sumBy } from "../../utils/math";
import {
  type AccountCategory,
  buildCategoryRecord,
  getAccountTypeConfig,
} from "../../config/account-types";
import { scalingGrowth } from "../../config/contribution-scaling";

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

/** A part year: its calendar year, and the share of it gone `before` the part (year 0's part is the
 *  year's rest, 1 − its share; a split retirement year's work months are its start, 0). */
export type PartYear = { year: number; before: number };

/** A year's contribution share (`proRate`) and its part: year 0's months left; a later retirement
 *  year's work months (`workShare`, UD-02); else the whole year, no part. */
export function contributionPart(
  yearIndex: number,
  { year, workShare }: { year: number; workShare: number },
  firstYearFraction: number,
): { proRate: number; part: PartYear | null } {
  if (yearIndex === 0)
    return {
      proRate: firstYearFraction,
      part: { year, before: 1 - firstYearFraction },
    };
  if (workShare > 0) return { proRate: workShare, part: { year, before: 0 } };
  return { proRate: 1, part: null };
}

/** A part year's cut to a spec's pro-rated amount: the months' share less what the part holds (its
 *  entry's left or checks share; with no schedule, an over-limit row at its configured rate from
 *  the year's start until its capped money runs out); negative when the part holds more. */
export function partYearCut(
  spec: Pick<ContributionSpec, "baseAnnual" | "partYear" | "configuredAnnual">,
  proRate: number,
  { year, before }: PartYear,
): number {
  const part = partYearOf(spec, year);
  const configured = spec.configuredAnnual;
  const capped = spec.baseAnnual;
  const left =
    part?.left ??
    (part
      ? capped * part.share
      : configured === undefined
        ? capped * proRate
        : Math.max(
            0,
            Math.min(capped, configured * (before + proRate)) -
              configured * before,
          ));
  return capped * proRate - left;
}

/** Each spec's cut (`partYearCut`) in spec order, as the year's slots and its account parts both
 *  take it; 0 for every spec in a whole year (`part` null). */
export const partYearCuts = (
  specs: readonly Parameters<typeof partYearCut>[0][],
  proRate: number,
  part: PartYear | null,
) =>
  specs.map((spec) => (part === null ? 0 : partYearCut(spec, proRate, part)));

/** A year's cuts: each spec's (`specCuts`, in spec order), their sum per category (`lateYearCut`,
 *  off the slots) and in all (`totalLateYearCut`, off year 0's paycheck amounts). */
export function yearCuts(
  specs: readonly Pick<ContributionSpec, "category">[],
  specCuts: readonly number[],
) {
  const lateYearCut = buildCategoryRecord(() => 0);
  specs.forEach((s, i) => (lateYearCut[s.category] += specCuts[i]!));
  const totalLateYearCut = sumBy(Object.values(lateYearCut), (v) => v);
  return { lateYearCut, totalLateYearCut, specCuts };
}

/** A later part year's cuts in its own money: each spec's cut, sized on its year-0 money
 *  (`baseAnnual`), as the same share of the year's capped money (`cappedAmounts`). */
export const cutsInYearMoney = (
  specs: readonly Pick<ContributionSpec, "baseAnnual">[],
  specCuts: readonly number[],
  cappedAmounts: readonly number[],
) =>
  specCuts.map(
    (cut, i) => cappedAmounts[i]! * safeDivide(cut, specs[i]!.baseAnnual, 0),
  );

/** A part year's cuts (`yearCuts`), and `inYearMoney`: them in the money of the year's capped
 *  amounts. Year 0's are sized in it; a later part year's, sized on year 0's (`baseAnnual`), are
 *  restated (`cutsInYearMoney`). */
export function basisCuts(
  specs: readonly Pick<
    ContributionSpec,
    "category" | "baseAnnual" | "partYear" | "configuredAnnual"
  >[],
  yearIndex: number,
  { proRate, part }: { proRate: number; part: PartYear | null },
) {
  const cuts = yearCuts(specs, partYearCuts(specs, proRate, part));
  const restated = yearIndex > 0 && part !== null;
  const inYearMoney = (cappedAmounts: readonly number[]) =>
    restated
      ? yearCuts(specs, cutsInYearMoney(specs, cuts.specCuts, cappedAmounts))
      : cuts;
  return { ...cuts, inYearMoney };
}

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

/** A dollar row's growth by IRS limits over its base year: 1 for a row that keeps its dollars. */
export function specLimitGrowth(
  spec: Pick<ContributionSpec, "contributionScaling">,
  limitGrowthFactor: number,
): number {
  return scalingGrowth(spec.contributionScaling) === "none"
    ? 1
    : limitGrowthFactor;
}

/** A row whose account's scaling sets its money (with limits, or none), whatever its method:
 *  it takes that ahead of the rows that share a slot by weight. */
export function setsItsDollars(
  spec: Pick<ContributionSpec, "contributionScaling">,
): boolean {
  return scalingGrowth(spec.contributionScaling) !== "account_type";
}

/** What a row's yearly amount follows: pay, IRS limit growth, or nothing (the same dollars). A
 *  percent-of-pay row follows pay; a dollar row its account's scaling, where `account_type` is
 *  its type's `fixedContribScalesWithSalary`. The display specs carry it too. */
export function contributionGrowth(
  spec: Pick<ContributionSpec, "contributionScaling" | "category"> & {
    method: string;
  },
): "pay" | "irs_limits" | "none" {
  if (spec.method === "percent_of_salary") return "pay";
  const growth = scalingGrowth(spec.contributionScaling);
  if (growth !== "account_type") return growth;
  return getAccountTypeConfig(spec.category).fixedContribScalesWithSalary
    ? "pay"
    : "irs_limits";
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
  if (contributionGrowth(spec) === "pay") {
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
  return spec.baseAnnual * specLimitGrowth(spec, params.limitGrowthFactor);
}
