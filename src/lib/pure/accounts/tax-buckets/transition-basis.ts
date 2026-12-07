/** Roth and brokerage basis at the Tax Buckets retirement transition. */
import type {
  AccountYearRothBasis,
  RothBasisMeta,
} from "@/lib/pure/accounts/account-balances.types";
import {
  conversionBasisOf,
  type ConversionLayer,
} from "@/lib/pure/accounts/early-access";
import {
  layersCappedTo,
  withConversionLayer,
} from "@/lib/pure/accounts/roth-basis-tracking";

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

type TransitionRothBasis = Pick<
  RothBasisMeta,
  "contributionBasis" | "conversionBasis" | "conversionLayers"
>;

/** A part with no Roth basis at the transition (not a Roth part, or no stored row). */
export const NO_ROTH_BASIS: TransitionRothBasis = {
  contributionBasis: 0,
  conversionBasis: 0,
  conversionLayers: [],
};

/** Roth basis at the transition: the engine's per-account figures, so the page and the
 *  projection read one number; without them, `projectContributionBasis`. */
export function transitionRothBasis(
  rothBasisMeta: RothBasisMeta | null,
  projectedRoth: AccountYearRothBasis = {},
  contributionByYear: Map<number, number> | undefined,
  transitionYear: number,
): TransitionRothBasis {
  const conversionBasis =
    projectedRoth.conversionBasisRemaining ??
    rothBasisMeta?.conversionBasis ??
    0;
  return {
    contributionBasis:
      projectedRoth.contributionBasisRemaining ??
      projectContributionBasis(
        rothBasisMeta,
        contributionByYear,
        transitionYear,
      ),
    conversionBasis,
    conversionLayers: rothBasisMeta
      ? layersAtTransition(
          rothBasisMeta.conversionLayers,
          conversionBasis,
          transitionYear,
        )
      : [],
  };
}

/** The stored layers at the transition's conversion basis: a lower figure keeps the newest
 *  (the later clocks), and an amount above them is the transition year's conversion. */
function layersAtTransition(
  stored: readonly ConversionLayer[],
  conversionBasis: number,
  transitionYear: number,
): ConversionLayer[] {
  const storedTotal = conversionBasisOf({ conversionLayers: stored });
  if (conversionBasis <= storedTotal)
    return layersCappedTo(stored, false, conversionBasis);
  return withConversionLayer(
    stored,
    transitionYear,
    conversionBasis - storedTotal,
  );
}

/** Brokerage cost basis at the transition: the engine's per-account basis, so the page
 *  and capital-gains tax read one figure; without it, `projectCostBasis`. */
export function transitionCostBasis(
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
