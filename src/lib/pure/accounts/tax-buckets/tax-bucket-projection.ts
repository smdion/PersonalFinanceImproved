/**
 * The Tax Buckets view at the retirement transition, from the engine's per-account balances,
 * assuming the plan is followed (unlike "now", which counts only real separations). A "now"
 * entry and its projected row are joined on the part's `accountKey`.
 */
import type { EngineYearProjection } from "@/lib/pure/engine/types/index";
import { transitionPointOf } from "@/lib/pure/accounts/tax-buckets/tax-bucket-transition";
import {
  isTaxFreeBucket,
  isAfterTaxType,
  earlyAccessRuleOf,
  tracksCostBasis,
} from "@/lib/config/account-types";
import {
  isRuleOf55Eligible,
  projectedSeparationYear,
} from "@/lib/pure/accounts/separation-year";
import {
  computeBrokerageAccess,
  accountAccessSlices,
  ageThresholdStatusOf,
  conversionLayersOf,
  type EarlyAccessSlice,
} from "@/lib/pure/accounts/early-access";
import type {
  AccountAnalysisEntry,
  PersonInfo,
} from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import type {
  AccountYearRothBasis,
  RothBasisMeta,
  RuleOf55Status,
  AccountKey,
} from "@/lib/pure/accounts/account-balances.types";
import { ageInYear } from "@/lib/utils/date";
import { entryKeyOf } from "@/lib/pure/accounts/account-part";

type TaxBucketProjectionResult = {
  /** Null when retirement began before year 0, or the run states no retirement
   *  year; the page says so rather than showing a zeroed view. */
  transitionYear: number | null;
  /** Retirement starts in year 0: the entries hold today's opening balances. */
  retirementStartsThisYear: boolean;
  entries: AccountAnalysisEntry[];
  /** "Now" accounts with no projected row, carried unchanged in `entries` and named
   *  here so the page flags them as not projected. */
  unmatchedAccountNames: string[];
  /** Accounts whose Roth basis entry predates the current year; the unmodeled gap
   *  may understate the projected basis. */
  staleBasisAccountNames: string[];
};

/** contributionBasis + every taxFree-bucket `contribution` from the basis row's year
 *  (which may lag the current year) through the transition year, inclusive. Employer
 *  match is excluded: never Roth basis. */
function projectContributionBasis(
  rothBasisMeta: RothBasisMeta | null,
  contributionByYear: Map<number, number> | undefined,
  transitionYear: number,
): number {
  if (!rothBasisMeta) return 0;
  let sum = rothBasisMeta.contributionBasis;
  if (!contributionByYear) return sum;
  for (const [year, contribution] of contributionByYear) {
    if (year >= rothBasisMeta.year && year <= transitionYear) {
      sum += contribution;
    }
  }
  return sum;
}

/** Roth basis at the transition: the engine's per-account figures, so the page and the
 *  projection read one number; without them, `projectContributionBasis`. */
function transitionRothBasis(
  rothBasisMeta: RothBasisMeta | null,
  projectedRoth: AccountYearRothBasis = {},
  contributionByYear: Map<number, number> | undefined,
  transitionYear: number,
): { contributionBasis: number; conversionBasis: number } {
  return {
    contributionBasis:
      projectedRoth.contributionBasisRemaining ??
      projectContributionBasis(
        rothBasisMeta,
        contributionByYear,
        transitionYear,
      ),
    conversionBasis:
      projectedRoth.conversionBasisRemaining ??
      rothBasisMeta?.conversionBasis ??
      0,
  };
}

/** Brokerage cost basis at the transition: the engine's per-account basis, so the page
 *  and capital-gains tax read one figure; without it, `projectCostBasis`. */
function transitionCostBasis(
  costBasis: number,
  projectedCostBasis: number | undefined,
  contributionByYear: Map<number, number> | undefined,
  currentYear: number,
  transitionYear: number,
): number {
  // Basis is what was paid, above the balance after a loss, as the engine
  // keeps it; the access slices cap it (computeBrokerageAccess).
  return (
    projectedCostBasis ??
    projectCostBasis(costBasis, contributionByYear, currentYear, transitionYear)
  );
}

/** Brokerage cost basis + every contribution from year 0 (the rest of this year) through
 *  the transition year, inclusive. All brokerage money is after-tax, so all of it is basis. */
function projectCostBasis(
  costBasis: number | null,
  contributionByYear: Map<number, number> | undefined,
  currentYear: number,
  transitionYear: number,
): number {
  if (costBasis == null) return 0;
  let sum = costBasis;
  if (!contributionByYear) return sum;
  for (const [year, contribution] of contributionByYear) {
    if (year >= currentYear && year <= transitionYear) {
      sum += contribution;
    }
  }
  return sum;
}

/** Rule of 55 for an assumed future year: a still-active job ("active") separates at
 *  `assumedYear`, capped by its projected separation year; any other source is reused
 *  unchanged. The engine's withdrawal eligibility reuses this too. */
export function projectRuleOf55(
  now: RuleOf55Status | null,
  assumedYear: number,
  birthYear: number,
  opts?: {
    /** Forces the projected verdict to ineligible, applied after the recompute below;
     *  keeps separation fields for display. Both callers must pass it identically; never
     *  applied to the "now" view (a forecasting assumption, not today's status). */
    forceIneligible?: boolean;
    /** Owner's planned retirement year: a still-active job ends by then, so retiring at
     *  50 isn't Rule-of-55 eligible at 55. Absent = no cap. */
    ownerRetirementYear?: number;
  },
): RuleOf55Status | null {
  let projected: RuleOf55Status | null = now;
  if (now && now.source === "active") {
    const separationYear = Math.min(
      projectedSeparationYear(now, opts?.ownerRetirementYear) ?? Infinity,
      assumedYear,
    );
    projected = {
      eligible: isRuleOf55Eligible(separationYear, birthYear),
      separationYear,
      source: now.source,
      knownFutureSeparationYear: now.knownFutureSeparationYear,
    };
  }
  if (!projected || !opts?.forceIneligible) return projected;
  return { ...projected, eligible: false };
}

export function computeTaxBucketProjection(input: {
  nowEntries: AccountAnalysisEntry[];
  projectionByYear: EngineYearProjection[];
  people: PersonInfo[];
  /** Rule of 55 forecasting override by personId, from the same setting the engine reads
   *  (`ruleOf55Override === false`). Kept off `PersonInfo`, which the "now" path shares
   *  and must never see it. */
  ruleOf55OverrideByPersonId?: Map<number, boolean>;
  /** Each person's planned retirement year — the same figure the engine
   *  puts on each account (`IndividualAccountInput.ownerRetirementYear`),
   *  so both agree on when a still-active job ends. */
  retirementYearByPersonId?: Map<number, number>;
  /** The plan's first retirement year (the engine's `retirementYear`). */
  retirementYear?: number;
}): TaxBucketProjectionResult {
  const {
    nowEntries,
    projectionByYear,
    people,
    ruleOf55OverrideByPersonId,
    retirementYearByPersonId,
  } = input;
  const peopleById = new Map(people.map((p) => [p.id, p]));

  const point = transitionPointOf(
    projectionByYear,
    nowEntries,
    input.retirementYear,
  );
  if (!point) {
    return {
      transitionYear: null,
      retirementStartsThisYear: false,
      entries: [],
      unmatchedAccountNames: [],
      staleBasisAccountNames: [],
    };
  }
  const { accumulationYears, currentYear } = point;
  const transitionYear = point.year;

  // Each key's contributions by year through the transition: taxFree rows
  // feed Roth basis, afterTax rows brokerage cost basis.
  const contributionsByKey = new Map<AccountKey, Map<number, number>>();
  for (const yearRow of accumulationYears) {
    for (const balance of yearRow.individualAccountBalances) {
      if (!isTaxFreeBucket(balance.taxType) && !isAfterTaxType(balance.taxType))
        continue;
      let yearMap = contributionsByKey.get(balance.accountKey);
      if (!yearMap) {
        yearMap = new Map();
        contributionsByKey.set(balance.accountKey, yearMap);
      }
      yearMap.set(yearRow.year, balance.contribution);
    }
  }

  const unmatchedAccountNames: string[] = [];
  const staleBasisAccountNames: string[] = [];

  const entries: AccountAnalysisEntry[] = nowEntries.map((now) => {
    const key = entryKeyOf(now);
    const projected = point.balanceByKey.get(key);
    if (!projected) {
      unmatchedAccountNames.push(now.displayName);
      return now;
    }

    const balance = projected.balance;
    const person =
      now.ownerPersonId != null ? peopleById.get(now.ownerPersonId) : undefined;

    // An account with no resolvable owner ID at all (data gap, not a real
    // joint account) gets no recomputation — same as the "now" view.
    if (now.ownerPersonId != null && !person) {
      return {
        ...now,
        balance,
        slices: [],
        ruleOf55: null,
        rothBasisMeta: null,
        ageThresholdStatus: null,
      };
    }

    let slices: EarlyAccessSlice[] = [];
    let ruleOf55: RuleOf55Status | null = now.ruleOf55;
    let rothBasisMeta: RothBasisMeta | null = now.rothBasisMeta;

    if (
      now.rothBasisMeta &&
      isTaxFreeBucket(now.taxType) &&
      now.rothBasisMeta.year < currentYear
    ) {
      staleBasisAccountNames.push(now.displayName);
    }

    if (now.ownerPersonId == null) {
      // Joint account, no single owner: age-gated rules stay unattributed; the
      // brokerage basis/growth split needs no person, so project it as below.
      let projectedCostBasis: number | null = now.costBasis;
      if (now.costBasis != null) {
        projectedCostBasis = transitionCostBasis(
          now.costBasis,
          projected.costBasis,
          contributionsByKey.get(key),
          currentYear,
          transitionYear,
        );
        slices = computeBrokerageAccess(balance, projectedCostBasis);
      }
      return {
        ...now,
        balance,
        slices,
        ruleOf55: null,
        rothBasisMeta: null,
        costBasis: projectedCostBasis,
      };
    }

    const ageAtTransition = ageInYear(person!.birthYear, transitionYear);
    const rule = earlyAccessRuleOf(now.category);
    const isRoth = isTaxFreeBucket(now.taxType);
    let basis = { contributionBasis: 0, conversionBasis: 0 };
    if (isRoth && (rule === "ira_59_half" || rule === "employer_plan")) {
      basis = transitionRothBasis(
        now.rothBasisMeta,
        projected.roth,
        contributionsByKey.get(key),
        transitionYear,
      );
      rothBasisMeta = now.rothBasisMeta
        ? { ...now.rothBasisMeta, ...basis }
        : null;
    }
    if (rule === "employer_plan") {
      ruleOf55 = projectRuleOf55(
        now.ruleOf55,
        transitionYear,
        person!.birthYear,
        {
          forceIneligible:
            ruleOf55OverrideByPersonId?.get(now.ownerPersonId) === false,
          ownerRetirementYear: retirementYearByPersonId?.get(now.ownerPersonId),
        },
      );
    }

    let costBasis = now.costBasis;
    if (costBasis != null && tracksCostBasis(now.category)) {
      // Brokerage: basis grows with each dollar put in (transitionCostBasis).
      costBasis = transitionCostBasis(
        costBasis,
        projected.costBasis,
        contributionsByKey.get(key),
        currentYear,
        transitionYear,
      );
    }
    slices = accountAccessSlices(
      rule,
      {
        balance,
        currentAge: ageAtTransition,
        currentYear: transitionYear,
        isRoth,
        ruleOf55Met: ruleOf55?.eligible ?? false,
        contributionBasis: basis.contributionBasis,
        conversionLayers: now.rothBasisMeta
          ? conversionLayersOf({ ...now.rothBasisMeta, ...basis })
          : [],
      },
      costBasis,
    );
    const ageThresholdStatus = ageThresholdStatusOf(rule, ageAtTransition);

    return {
      ...now,
      balance,
      slices,
      ruleOf55,
      rothBasisMeta,
      costBasis,
      ageThresholdStatus,
    };
  });

  return {
    transitionYear,
    retirementStartsThisYear: point.startsThisYear,
    entries,
    unmatchedAccountNames,
    staleBasisAccountNames,
  };
}
