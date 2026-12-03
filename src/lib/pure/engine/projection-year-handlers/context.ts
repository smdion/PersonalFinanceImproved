/**
 * buildProjectionContext — builds the immutable context for a projection run.
 */
import { runInflationPath } from "../inflation-path";
import type { ProjectionInput } from "../types/projection-result";
import type { AccountCategory } from "../../../config/account-types";
import {
  getAllCategories,
  categoriesWithIrsLimit,
  isOverflowTarget,
} from "../../../config/account-types";
import { MONTHS_PER_YEAR } from "../../../constants";
import type { WithdrawalStrategyType } from "@/lib/config/withdrawal-strategies";
import { getStrategyDefaults } from "@/lib/config/withdrawal-strategies";
import { makeIndKey } from "../individual-accounts/ledger";
import { hasRealAccount } from "../../accounts/account-part";
import { declareOpeningParts } from "../opening-state";
import { getRmdStartAge } from "../../../config/rmd-tables";
import type { BrokerageGoal, ProjectionContext } from "./types";
import type { EnginePart } from "../../accounts/account-balances.types";

// ---------------------------------------------------------------------------
// Context and state builders
// ---------------------------------------------------------------------------

/**
 * Build the immutable projection context from input and validated rates.
 */
export function buildProjectionContext(
  input: ProjectionInput,
  validated: {
    salaryGrowthRate: number;
    inflationRate: number;
    postRetirementInflationRate: number;
  },
): Omit<ProjectionContext, "lumpSumTargets"> {
  const ACCOUNT_CATEGORIES: AccountCategory[] = getAllCategories();
  const OVERFLOW_CATEGORY: AccountCategory =
    ACCOUNT_CATEGORIES.find(isOverflowTarget)!;
  const TAX_ADVANTAGED = new Set<AccountCategory>(categoriesWithIrsLimit());

  // Pre-sort profile switches
  const sortedProfileSwitches = [...(input.profileSwitches ?? [])].sort(
    (a, b) => a.year - b.year,
  );

  // Sort overrides by year
  const sortedAccOverrides = [...input.accumulationOverrides].sort(
    (a, b) => a.year - b.year,
  );
  const sortedDecumulationOverrides = [...input.decumulationOverrides].sort(
    (a, b) => a.year - b.year,
  );

  // Build salary override map (household-level fallback)
  const salaryOverrideMap = new Map<number, number>();
  for (const o of input.salaryOverrides) salaryOverrideMap.set(o.year, o.value);

  // Build per-person salary override map: year -> personId -> value
  const perPersonSalaryOverrides = new Map<number, Map<number, number>>();
  if (input.perPersonSalaryOverrides) {
    for (const o of input.perPersonSalaryOverrides) {
      if (!perPersonSalaryOverrides.has(o.year))
        perPersonSalaryOverrides.set(o.year, new Map());
      perPersonSalaryOverrides.get(o.year)!.set(o.personId, o.value);
    }
  }
  const hasPerPersonSalary =
    input.salaryByPerson && Object.keys(input.salaryByPerson).length > 0;

  const currentYearBonusAdjustment = new Map<number, number>();
  if (input.currentYearBonusAdjustment) {
    for (const [personId, delta] of Object.entries(
      input.currentYearBonusAdjustment,
    )) {
      currentYearBonusAdjustment.set(Number(personId), delta);
    }
  }

  // Each person's working years: their job's, ending the year before their
  // own retirement when that precedes the plan's. Outside them they have no
  // pay and all their contributions stop (pre-year-setup).
  const workingYearsByPerson: Record<
    number,
    { start: number | null; end: number | null }
  > = { ...input.workingYearsByPerson };
  if (input.retirementYearByPerson && hasPerPersonSalary) {
    for (const [pidStr, retirementYear] of Object.entries(
      input.retirementYearByPerson,
    )) {
      const pid = Number(pidStr);
      if (retirementYear >= input.retirementYear) continue;
      const job = workingYearsByPerson[pid];
      workingYearsByPerson[pid] = {
        start: job?.start ?? null,
        end: Math.min(job?.end ?? Infinity, retirementYear - 1),
      };
    }
  }

  // Build budget override map (monthly budget -> annual; sticky-forward)
  const budgetOverrideMap = new Map<number, number>();
  for (const o of input.budgetOverrides)
    budgetOverrideMap.set(o.year, o.value * MONTHS_PER_YEAR);

  // Build brokerage goals by year (sorted by priority within each year)
  const brokerageGoalsByYear = new Map<number, BrokerageGoal[]>();
  if (input.brokerageGoals) {
    for (const g of input.brokerageGoals) {
      if (!brokerageGoalsByYear.has(g.targetYear))
        brokerageGoalsByYear.set(g.targetYear, []);
      brokerageGoalsByYear.get(g.targetYear)!.push(g);
    }
    brokerageGoalsByYear.forEach((goals) => {
      goals.sort((a, b) => a.priority - b.priority);
    });
  }

  // Build return rate map (age -> rate)
  const returnRateMap = new Map<number, number>();
  for (const r of input.returnRates) {
    // Extract age from label like "Age 39"
    const ageMatch = r.label.match(/(\d+)/);
    if (ageMatch) returnRateMap.set(Number(ageMatch[1]), r.rate);
  }

  const yearsToProject = Math.max(
    0,
    input.projectionEndYear - input.asOfDate.getFullYear() + 1,
  );

  // First-year pro-rating: remaining contributable months.
  // If past mid-month (day > 15), current month's contribution is assumed done → exclude it.
  // Otherwise include it (e.g., Jan 1 → 12 months, Jul 1 → 6 months, Mar 30 → 9 months).
  const pastMidMonth = input.asOfDate.getDate() > 15;
  const monthsRemaining =
    MONTHS_PER_YEAR - input.asOfDate.getMonth() - (pastMidMonth ? 1 : 0);
  const firstYearFraction = monthsRemaining / MONTHS_PER_YEAR;

  const rmdStartAge =
    input.birthYear != null ? getRmdStartAge(input.birthYear) : null;

  const rmdStartAgeByPerson = rmdStartAges(input);

  const indAccounts = openingParts(input);
  const holdsRealAccount = indAccounts.some(hasRealAccount);
  const indKey = makeIndKey();
  const indParentCat = new Map<string, string>();
  for (const ia of indAccounts) {
    if (ia.parentCategory) indParentCat.set(indKey(ia), ia.parentCategory);
  }

  // Spending strategy tracking
  const activeStrategy: WithdrawalStrategyType =
    input.decumulationDefaults.withdrawalStrategy ?? "fixed";
  const activeStrategyParams: Record<string, number | boolean> = {
    ...getStrategyDefaults(activeStrategy),
    ...(input.decumulationDefaults.strategyParams?.[activeStrategy] ?? {}),
  };

  return {
    input,
    salaryGrowthRate: validated.salaryGrowthRate,
    planInflationRate: validated.inflationRate,
    validatedPostRetirementInflation: validated.postRetirementInflationRate,
    inflation: runInflationPath(input, validated),
    salaryOverrideMap,
    perPersonSalaryOverrides,
    currentYearBonusAdjustment,
    budgetOverrideMap,
    returnRateMap,
    brokerageGoalsByYear,
    sortedAccOverrides,
    sortedDecumulationOverrides,
    sortedProfileSwitches,
    holdsRealAccount,
    indAccounts,
    indKey,
    indParentCat,
    personNameOf: personNameLookup(input, indAccounts),
    hasPerPersonSalary: !!hasPerPersonSalary,
    workingYearsByPerson,
    activeStrategy,
    activeStrategyParams,
    firstYearFraction,
    rmdStartAge,
    rmdStartAgeByPerson,
    primaryPersonId: input.primaryPersonId ?? input.people[0]?.personId ?? null,
    yearsToProject,
    ACCOUNT_CATEGORIES,
    OVERFLOW_CATEGORY,
    TAX_ADVANTAGED,
  };
}

/** A person's name, for a warning: their Social Security entry's, else an account's owner's. */
function personNameLookup(
  input: ProjectionInput,
  parts: EnginePart[],
): ProjectionContext["personNameOf"] {
  return (personId) =>
    input.socialSecurityEntries?.find((e) => e.personId === personId)
      ?.personName ??
    parts.find((a) => a.ownerPersonId === personId)?.ownerName;
}

/** Each person's RMD start age, from their birth year in `people`; the spouse
 *  link from their Social Security entry (two or more people send one each). */
function rmdStartAges(
  input: ProjectionInput,
): ProjectionContext["rmdStartAgeByPerson"] {
  const spouseOf = new Map(
    (input.socialSecurityEntries ?? []).map((e) => [
      e.personId,
      e.spousePersonId,
    ]),
  );
  return new Map(
    input.people.map((p) => [
      p.personId,
      {
        startAge: getRmdStartAge(p.birthYear),
        birthYear: p.birthYear,
        spousePersonId: spouseOf.get(p.personId),
      },
    ]),
  );
}

/** The opening parts, each owner's birth their one in `people`; a part whose
 *  owner isn't there has none (input validation notes it). */
function openingParts(input: ProjectionInput): EnginePart[] {
  const birthOf = new Map(
    input.people.map((p) => [
      p.personId,
      { year: p.birthYear, month: p.birthMonth },
    ]),
  );
  return declareOpeningParts(input.individualAccounts, input).map((ia) =>
    ia.ownerPersonId == null
      ? ia
      : { ...ia, ownerBirth: birthOf.get(ia.ownerPersonId) },
  );
}
