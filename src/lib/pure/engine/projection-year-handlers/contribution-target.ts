import {
  type AccountCategory,
  buildCategoryRecord,
  getAllCategories,
  isPortfolioParent,
} from "../../../config/account-types";
import { roundToCents, sumBy, safeDivide } from "../../../utils/math";
import { partYearCuts, partYearMatchShares } from "../contribution-projection";
import type { resolveAccumulationConfig } from "../override-resolution";
import { contributionStateForYear } from "@/lib/pure/contributions/contribution-state";
import type {
  PreYearSetup,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** Year 0's basis (UD-01): paycheck amounts or specs, share, late-year cut. */
export function yearZeroBasis(
  yearIndex: number,
  setup: PreYearSetup,
  activeBaseYearContributions: ProjectionLoopState["activeBaseYearContributions"],
  activeBaseYearEmployerMatch: ProjectionLoopState["activeBaseYearEmployerMatch"],
  firstYearFraction: number,
  contributionSpecs: ProjectionLoopState["contributionSpecs"],
) {
  // Year 0 uses the paycheck's per-account amounts (salary × rate can make
  // false overflow), unless someone isn't at work: the paycheck doesn't know
  // that; the specs do. A job starting or ending this year: its cut below.
  const useRealContributions =
    yearIndex === 0 &&
    !setup.yearSpecs &&
    activeBaseYearContributions &&
    activeBaseYearEmployerMatch;

  // Pro-rate year 0 contributions/match based on months remaining in the year
  const proRate = yearIndex === 0 ? firstYearFraction : 1;

  // Year 0 counts what's left this year: each spec's cut (partYearCuts), summed per
  // category, comes off the pro-rated amount.
  const specs = contributionSpecs ?? [];
  const cutYear = yearIndex === 0 ? setup.year : null;
  const specCuts = partYearCuts(specs, proRate, cutYear);
  const lateYearCut = buildCategoryRecord(() => 0);
  specs.forEach((s, i) => (lateYearCut[s.category] += specCuts[i]!));
  const totalLateYearCut = sumBy(Object.values(lateYearCut), (v) => v);
  const cuts = { lateYearCut, totalLateYearCut, specCuts };
  return { useRealContributions, proRate, ...cuts };
}

/** The year's contribution target and employer match, before IRS caps. */
export function yearContributionTarget(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: PreYearSetup,
  basis: ReturnType<typeof yearZeroBasis>,
  terms: {
    config: ReturnType<typeof resolveAccumulationConfig>;
    lgf: number;
    contributionSpecs: ProjectionLoopState["contributionSpecs"];
  },
) {
  const { useRealContributions, proRate, totalLateYearCut } = basis;
  const { config, lgf, contributionSpecs } = terms;
  const { hasPerPersonSalary, input } = ctx;
  const { effectiveSalary: projectedSalary } = setup;
  const projectedSalaryByPerson = setup.effectiveSalaryByPerson;
  const activeBaseYearContributions = state.activeBaseYearContributions;
  const activeBaseYearEmployerMatch = state.activeBaseYearEmployerMatch;
  const activeEmployerMatchRateByCategory =
    state.activeEmployerMatchRateByCategory;
  let targetContribution: number;
  if (useRealContributions) {
    targetContribution = roundToCents(
      Object.values(activeBaseYearContributions!).reduce((s, v) => s + v, 0) *
        proRate -
        totalLateYearCut,
    );
  } else if (contributionSpecs && contributionSpecs.length > 0) {
    // Sum projected per-account contributions (before IRS capping)
    targetContribution = roundToCents(
      contributionSpecs.reduce((sum, spec) => {
        if (spec.method === "percent_of_salary") {
          return sum + projectedSalary * spec.salaryFraction * spec.value;
        }
        return sum + spec.baseAnnual * lgf;
      }, 0) * proRate,
    );
  } else {
    targetContribution = roundToCents(
      projectedSalary * Math.max(0, config.contributionRate) * proRate,
    );
  }

  // Employer match (grows with salary in future years; pro-rated for year 0)
  const specs = contributionSpecs ?? [];
  const match = partYearMatchShares(specs, proRate, setup.year);
  const matchBase = (category: AccountCategory) =>
    useRealContributions
      ? (activeBaseYearEmployerMatch![category] ?? 0)
      : projectedSalary *
        Math.max(0, activeEmployerMatchRateByCategory[category] ?? 0);
  const yearEmployerMatch: Record<AccountCategory, number> = Object.fromEntries(
    getAllCategories().map((cat) => [
      cat,
      roundToCents(matchBase(cat) * match.factor(cat)),
    ]),
  ) as Record<AccountCategory, number>;
  // With pay per person, each spec's match is its share of the category's
  // base-year match grown with its own person's pay, not the household
  // rate: raises differ, and someone may not be at work this year.
  const baseSalaryByPerson = input.salaryByPerson ?? {};
  const personPay = hasPerPersonSalary
    ? { projected: projectedSalaryByPerson, base: baseSalaryByPerson }
    : undefined;
  if (!useRealContributions && hasPerPersonSalary && contributionSpecs) {
    const payRatio = (personId: number | null | undefined) =>
      personId == null
        ? safeDivide(projectedSalary, input.currentSalary, 0)
        : safeDivide(
            projectedSalaryByPerson.get(personId) ?? 0,
            baseSalaryByPerson[personId] ?? 0,
            0,
          );
    // A category with no spec holding its match keeps the household rate
    // (specs saying nothing about whose it is) — unless someone's away,
    // when the away specs are what's left of it.
    const owned = new Set(
      contributionSpecs
        .filter((s) => (s.employerShare ?? 0) > 0)
        .map((s) => s.category),
    );
    for (const cat of getAllCategories())
      if (owned.has(cat) || setup.yearSpecs) yearEmployerMatch[cat] = 0;
    for (const spec of contributionSpecs)
      yearEmployerMatch[spec.category] +=
        (spec.employerShare ?? 0) *
        (activeBaseYearEmployerMatch?.[spec.category] ??
          Math.max(0, activeEmployerMatchRateByCategory[spec.category] ?? 0) *
            input.currentSalary) *
        payRatio(spec.personId) *
        match.share(spec);
    for (const cat of getAllCategories())
      yearEmployerMatch[cat] = roundToCents(yearEmployerMatch[cat]);
  }
  const contribution = contributionStateForYear({
    actual: Boolean(useRealContributions),
    savingStopped: setup.savingStopped,
    rate: config.contributionRate,
    defaultRate: state.accumulationDefaults.contributionRate,
    salary: projectedSalary,
  });
  // Stopped: no contributions and no match, whichever path sized them.
  if (contribution.kind === "stopped") {
    targetContribution = 0;
    for (const cat of getAllCategories()) yearEmployerMatch[cat] = 0;
  }

  // Paused: no match that depends on contributing; flat employer money stays.
  if (contribution.kind === "paused") {
    if (!contributionSpecs?.length) {
      for (const cat of getAllCategories()) yearEmployerMatch[cat] = 0;
    } else {
      const kept = buildCategoryRecord(() => 1);
      for (const spec of contributionSpecs)
        if (
          !isPortfolioParent(spec.parentCategory) &&
          spec.matchNeedsContribution !== false
        )
          kept[spec.category] -= spec.employerShare ?? 0;
      for (const cat of getAllCategories().filter((c) => c in kept))
        yearEmployerMatch[cat] = roundToCents(
          yearEmployerMatch[cat] * Math.max(0, kept[cat]),
        );
    }
  }

  const sized = { targetContribution, yearEmployerMatch, personPay };
  return { ...sized, contribution, employerWeight: match.weight };
}
