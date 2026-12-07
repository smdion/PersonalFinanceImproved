/**
 * Tracked Roth basis per account and projected year: seeded from `rothBasisMeta`, grown by
 * contributions and conversions (each its year's layer), drawn down by withdrawals (slicing a
 * flow, not a balance).
 */
import { roundToCents } from "@/lib/utils/math";
import type {
  ConversionTaken,
  RothBasisMeta,
} from "@/lib/pure/accounts/account-balances.types";
import {
  conversionBasisOf,
  type BasisByClock,
  type ConversionLayer,
} from "@/lib/pure/accounts/early-access";
import type { BasisBelowZero } from "@/lib/pure/accounts/stored-roth-basis";

/** Running per-account Roth basis state for one projected year. */
export type RothBasisState = {
  contributionBasis: number;
  /** Conversion basis by conversion, oldest first (they come out first in,
   *  first out: Reg. 1.408A-6 A-8); the only record of conversion basis
   *  (`conversionBasisOf`). */
  conversionLayers: readonly ConversionLayer[];
  /** `account_basis.year` this state was seeded from; null when the
   *  household has no row for this account at all (basis starts at 0 and
   *  grows only from modeled contributions). */
  sourceYear: number | null;
  /** From `account_basis.isSeeded` — a carried-forward, never-reviewed
   *  row. Carried into the UI disclosure, not acted on differently here. */
  isSeeded: boolean;
  /** `sourceYear < projectionStartYear`: years before the projection aren't modeled,
   *  so tracked basis understates real basis; surfaced as `roth.basisUncertain`. */
  stale: boolean;
  /** The seed row's figures below zero, read as 0 (`readStoredRothBasis`). */
  belowZero?: BasisBelowZero;
};

/** Whether tracked basis may understate real basis: its seed row is stale,
 *  auto-seeded, or held a figure below zero. */
export function isBasisUncertain(state: RothBasisState): boolean {
  return state.stale || state.isSeeded || state.belowZero != null;
}

/** How much of one account's withdrawal this year came from each basis
 *  source vs. growth. Always sums to the withdrawal amount it was sliced
 *  from (conservation invariant). */
export type BasisDraw = {
  contributionDrawn: number;
  conversionDrawn: number;
  growthDrawn: number;
};

const ZERO_DRAW: BasisDraw = {
  contributionDrawn: 0,
  conversionDrawn: 0,
  growthDrawn: 0,
};

/** Keeps `total` dollars of `layers`, from the front (the oldest) or from
 *  the back (the newest), in their order. */
export function layersCappedTo(
  layers: readonly ConversionLayer[],
  keepFromFront: boolean,
  total: number,
): ConversionLayer[] {
  const ordered = keepFromFront ? layers : [...layers].reverse();
  let left = Math.max(0, total);
  const kept: ConversionLayer[] = [];
  for (const layer of ordered) {
    const amount = roundToCents(Math.min(layer.amount, left));
    left = roundToCents(left - amount);
    if (amount > 0) kept.push({ year: layer.year, amount });
  }
  return keepFromFront ? kept : kept.reverse();
}

/** Seeds tracked basis from the "now" `rothBasisMeta`; `meta == null` (no
 *  `account_basis` row) seeds all zeros, grown by modeled contributions. */
export function initRothBasisState(
  meta: RothBasisMeta | null,
  projectionStartYear: number,
): RothBasisState {
  if (!meta) {
    return {
      contributionBasis: 0,
      conversionLayers: [],
      sourceYear: null,
      isSeeded: false,
      stale: false,
    };
  }
  return {
    contributionBasis: meta.contributionBasis,
    conversionLayers: meta.conversionLayers,
    sourceYear: meta.year,
    isSeeded: meta.isSeeded,
    stale: meta.year < projectionStartYear,
    ...(meta.belowZero ? { belowZero: meta.belowZero } : {}),
  };
}

/** Adds one accumulation year's contribution to contribution basis. Must exclude
 *  employer match (never Roth basis). Never mutates `state`. */
export function accrueContributionBasis(
  state: RothBasisState,
  contributionThisYear: number,
): RothBasisState {
  if (contributionThisYear <= 0) return state;
  return {
    ...state,
    contributionBasis: roundToCents(
      state.contributionBasis + contributionThisYear,
    ),
  };
}

/** How `amount` of a Roth's basis comes out: contribution basis first, then
 *  conversions oldest first (Reg. 1.408A-6 A-8; Notice 2010-84 Q&A-13). */
export function takeInOrder<L extends ConversionLayer>(
  amount: number,
  basis: { contributionBasis: number; layers: readonly L[] },
): { contribution: number; layers: (L & { taken: number })[] } {
  const contribution = Math.min(amount, basis.contributionBasis);
  let left = amount - contribution;
  const layers = basis.layers.map((layer) => {
    const taken = Math.min(left, layer.amount);
    left -= taken;
    return { ...layer, taken };
  });
  return { contribution, layers };
}

/** The conversions in their clocks that `basisOut` dollars of a Roth's
 *  basis take (`takeInOrder`), oldest first, unrounded. */
function inClockTaken(basisOut: number, basis: BasisByClock) {
  return takeInOrder(basisOut, basis).layers.filter(
    (layer) => !layer.seasoned && layer.taken > 0,
  );
}

/** The part of a designated Roth draw's basis portion that comes from
 *  conversions in their clocks (`takeInOrder`). */
export function recapturedConversions(
  basisPortion: number,
  basis: BasisByClock,
): number {
  return roundToCents(
    inClockTaken(basisPortion, basis).reduce(
      (sum, layer) => sum + layer.taken,
      0,
    ),
  );
}

/** Each conversion in its clock that `basisOut` dollars of a Roth's basis
 *  take, with the dollars taken, oldest first. */
export function conversionsInClockTaken(
  basisOut: number,
  basis: BasisByClock,
): ConversionTaken[] {
  return inClockTaken(basisOut, basis).map((layer) => ({
    year: layer.year,
    taken: roundToCents(layer.taken),
  }));
}

/** `layers` with a conversion of `amount` in `year`: that year's layer, or a
 *  new one in year order (a second conversion that year joins it). */
export function withConversionLayer(
  layers: readonly ConversionLayer[],
  year: number,
  amount: number,
): ConversionLayer[] {
  if (!layers.some((layer) => layer.year === year))
    return [...layers, { year, amount: roundToCents(amount) }].sort(
      (a, b) => a.year - b.year,
    );
  return layers.map((layer) =>
    layer.year === year
      ? { year, amount: roundToCents(layer.amount + amount) }
      : layer,
  );
}

/** Adds one year's conversion to conversion basis as that year's layer
 *  (`withConversionLayer`). Never mutates `state`. */
export function addConversionBasis(
  state: RothBasisState,
  year: number,
  amount: number,
): RothBasisState {
  if (amount <= 0) return state;
  return {
    ...state,
    conversionLayers: withConversionLayer(state.conversionLayers, year, amount),
  };
}

/** Contribution and conversion basis together. */
export function trackedBasisOf(state: RothBasisState): number {
  return state.contributionBasis + conversionBasisOf(state);
}

/** The share of a `pro_rata` Roth draw that returns basis: basis over the balance just before
 *  the draw, at most 1; none from an empty balance. */
export function proRataBasisShare(basis: number, balance: number): number {
  return balance > 0 ? Math.min(1, basis / balance) : 0;
}

/**
 * Slices one withdrawal into contribution basis / conversion basis / growth by `rothOrderingRules`:
 * `basis_first` takes basis before growth, `pro_rata` its basis/balance ratio just before the
 * draw; basis comes out in `takeInOrder`'s order. Never mutates `input.state`.
 */
export function drawFromBasis(input: {
  state: RothBasisState;
  orderingRule: "basis_first" | "pro_rata";
  balanceBeforeWithdrawal: number;
  withdrawal: number;
}): BasisDraw {
  const { state, orderingRule, balanceBeforeWithdrawal, withdrawal } = input;
  if (withdrawal <= 0) return ZERO_DRAW;
  const basisOut =
    orderingRule === "basis_first"
      ? withdrawal
      : withdrawal *
        proRataBasisShare(trackedBasisOf(state), balanceBeforeWithdrawal);
  const out = takeInOrder(basisOut, {
    contributionBasis: state.contributionBasis,
    layers: state.conversionLayers,
  });
  const contributionDrawn = roundToCents(out.contribution);
  const conversionDrawn = roundToCents(
    out.layers.reduce((sum, layer) => sum + layer.taken, 0),
  );
  const growthDrawn = roundToCents(
    withdrawal - contributionDrawn - conversionDrawn,
  );
  return { contributionDrawn, conversionDrawn, growthDrawn };
}

/** Applies a `BasisDraw`, decrementing the running totals, floored at 0 against
 *  rounding residue. Never mutates `state`. */
export function applyBasisDraw(
  state: RothBasisState,
  draw: BasisDraw,
): RothBasisState {
  const conversionBasis = Math.max(
    0,
    roundToCents(conversionBasisOf(state) - draw.conversionDrawn),
  );
  return {
    ...state,
    contributionBasis: Math.max(
      0,
      roundToCents(state.contributionBasis - draw.contributionDrawn),
    ),
    // Oldest conversions come out first: the layers left are the newest.
    conversionLayers: layersCappedTo(
      state.conversionLayers,
      false,
      conversionBasis,
    ),
  };
}

/** Caps basis at the balance after market losses, contribution then conversion (the
 *  order `early-access.ts` uses), so tracked state and the predicates agree;
 *  `balance === 0` clamps both to 0. */
export function clampBasisToBalance(
  state: RothBasisState,
  balance: number,
): RothBasisState {
  const conversionBasis = conversionBasisOf(state);
  if (state.contributionBasis + conversionBasis <= balance) return state;
  const cappedContribution = Math.max(
    0,
    Math.min(state.contributionBasis, balance),
  );
  const cappedConversion = Math.max(
    0,
    Math.min(conversionBasis, balance - cappedContribution),
  );
  return {
    ...state,
    contributionBasis: roundToCents(cappedContribution),
    // The cap keeps the oldest conversions, as `computeRothIraAccess` does.
    conversionLayers: layersCappedTo(
      state.conversionLayers,
      true,
      roundToCents(cappedConversion),
    ),
  };
}
