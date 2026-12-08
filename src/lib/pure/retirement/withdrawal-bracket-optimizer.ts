/**
 * Searches the household's own marginal bracket rates for the `rothBracketTarget` minimizing
 * lifetime tax plus a terminal penalty on unconverted Traditional money, while funding spending.
 * Calls `calculateProjection()` as a black box via `decumulationOverrides`; no engine changes.
 */
import { withControlledOverrides } from "@/lib/pure/contributions/controlled-overrides";
import {
  calculateProjection,
  conversionOff,
  resolveDecumulationConfig,
} from "../engine";
import type {
  ProjectionInput,
  DecumulationOverride,
  EngineDecumulationYear,
} from "../engine/types";

/** Tax rate assumed on the Traditional balance left at the plan's end: a
 *  flat guess, not the household's own future bracket. The ranking is
 *  insensitive to it above about 3%. */
export const ASSUMED_TERMINAL_RATE = 0.22;

export type BracketOptimizerCandidate = {
  target: number;
  netCost: number;
  /** Σ (`taxCost` + `rothConversionTaxCost` + `penaltyCost` + `irmaaCost`) over decumulation:
   *  the tax half of `netCost`, exposed so a comparison UI can show the real tradeoff. */
  lifetimeTax: number;
  /** Traditional (pre-tax) balance left at end of plan for this candidate —
   *  the quantity the terminal-value penalty in `netCost` is applied to. */
  traditionalEnd: number;
  /** Ranking signal: floored `unmetNeed` summed over `unmetNeedMaterial` years. Never add
   *  `penaltyAvoidedShortfall`/`nonRetirementShortfall`: they're subsets of `unmetNeed`. */
  shortfallScore: number;
  /** `retirementDepletionAge !== null`: a hard exclusion regardless of `netCost`. Depletion
   *  only, not assessPlan: unmet spending is ranked by `shortfallScore`, so a household where
   *  every candidate falls short still gets a ranking. */
  depleted: boolean;
};

export type BracketOptimizerResult = {
  /** The target to switch to. `null` = the current setting already scores
   *  best among the candidates (or no candidate is feasible), i.e. there
   *  is nothing to recommend. */
  recommendedTarget: number | null;
  /** The household's current `rothBracketTarget`, echoed back so a caller
   *  doesn't need to re-derive it from `input` to compare against
   *  `recommendedTarget`. `null` when the plan has none configured. */
  currentTarget: number | null;
  candidates: BracketOptimizerCandidate[];
};

/**
 * Candidate rates: the marginal rates of every stored tax year the plan reads (the newest's
 * `taxBrackets` and each `earlierTaxYears` entry's), plus its current `rothBracketTarget`, so
 * staying put is scored too. De-duplicated, ascending.
 */
function candidateRates(input: ProjectionInput): number[] {
  const { taxBrackets, earlierTaxYears, rothBracketTarget } =
    input.decumulationDefaults.distributionTaxRates;
  const rates = new Set<number>();
  for (const brackets of [
    taxBrackets,
    ...(earlierTaxYears ?? []).map((y) => y.taxBrackets),
  ]) {
    for (const b of brackets ?? []) if (b.rate > 0) rates.add(b.rate);
  }
  if (rothBracketTarget != null) rates.add(rothBracketTarget);
  return Array.from(rates).sort((a, b) => a - b);
}

/** First year the plan is in decumulation — the input's own year, not a
 *  scan of `projectionByYear` (this runs BEFORE any projection exists). */
function firstDecumulationYear(input: ProjectionInput): number {
  return input.retirementYear;
}

/**
 * One candidate's input: a sticky `decumulationOverrides` entry from the first decumulation year,
 * moving `rothConversionTarget` and `rmdSmoothingMaxBracketTarget` with the bracket target when
 * those features are on, so each candidate is one the household could really adopt.
 */
function buildCandidateInput(
  input: ProjectionInput,
  target: number,
): ProjectionInput {
  const { distributionTaxRates } = input.decumulationDefaults;
  const override: DecumulationOverride = {
    year: firstDecumulationYear(input),
    rothBracketTarget: target,
    // A 0% target leaves the conversion rate unset: a rate of 0 is off, a 0% bracket converts.
    // A saved rate of 0 stays: the household's conversions are off, so its candidates are too.
    ...(distributionTaxRates.enableRothConversions &&
    target > 0 &&
    !conversionOff(distributionTaxRates.rothConversionTarget)
      ? { rothConversionTarget: target }
      : {}),
    ...(input.decumulationDefaults.rmdSmoothingEnabled
      ? { rmdSmoothingMaxBracketTarget: target }
      : {}),
  };
  return {
    ...input,
    // The candidate's fields win over the saved rows' — a saved later-year
    // row must not quietly undo the target being scored.
    decumulationOverrides: withControlledOverrides(
      input.decumulationOverrides,
      [override, ...savedRateRows(input, override)],
    ),
  };
}

/** withControlledOverrides strips the saved rows' rates; savedRateRows puts back, at the
 *  candidate's first year and each later saved row's year, the rate the engine's resolver reads
 *  there: 0 stays off, any other rate becomes the candidate's. */
function savedRateRows(
  input: ProjectionInput,
  override: DecumulationOverride,
): DecumulationOverride[] {
  const rate = override.rothConversionTarget;
  if (rate === undefined) return [];
  const saved = [...input.decumulationOverrides].sort(
    (a, b) => a.year - b.year,
  );
  const years = [
    override.year,
    ...new Set(saved.map((o) => o.year).filter((y) => y > override.year)),
  ];
  const live = years.map((year) => ({
    year,
    off: conversionOff(
      resolveDecumulationConfig(year, input.decumulationDefaults, saved)
        .rothConversionTarget,
    ),
  }));
  if (!live.some((l) => l.off)) return [];
  return live.map((l) => ({
    year: l.year,
    rothConversionTarget: l.off ? 0 : rate,
  }));
}

function decumulationYears(
  projectionByYear: (EngineDecumulationYear | { phase: string })[],
): EngineDecumulationYear[] {
  return projectionByYear.filter(
    (y): y is EngineDecumulationYear => y.phase === "decumulation",
  );
}

/**
 * `netCost = lifetimeTax + ASSUMED_TERMINAL_RATE * finalYear.balanceByTaxType.preTax`. The
 * terminal term is required: without it the objective always prefers the highest target.
 */
function scoreCandidate(
  target: number,
  result: ReturnType<typeof calculateProjection>,
): BracketOptimizerCandidate {
  const decumYears = decumulationYears(result.projectionByYear);
  const lifetimeTax = decumYears.reduce(
    (sum, y) =>
      sum +
      y.taxCost +
      y.rothConversionTaxCost +
      (y.penaltyCost ?? 0) +
      y.irmaaCost,
    0,
  );
  const finalYear = result.projectionByYear[result.projectionByYear.length - 1];
  const traditionalEnd = finalYear?.balanceByTaxType.preTax ?? 0;
  const netCost = lifetimeTax + ASSUMED_TERMINAL_RATE * traditionalEnd;

  // Ranking signal: floored `unmetNeed` keyed off the canonical `unmetNeedMaterial` flag (see
  // BracketOptimizerCandidate.shortfallScore).
  const shortfallScore = decumYears.reduce(
    (sum, y) => sum + (y.unmetNeedMaterial ? (y.unmetNeed ?? 0) : 0),
    0,
  );

  return {
    target,
    netCost,
    lifetimeTax,
    traditionalEnd,
    shortfallScore,
    depleted: result.retirementDepletionAge !== null,
  };
}

/** Shortfall gap (dollars) below which two candidates tie: the solver's
 *  rounding moves `shortfallScore` by a few dollars between targets, and a
 *  strict comparison would let that noise pick the recommendation. */
const SHORTFALL_TIE_TOLERANCE = 50;

/**
 * Rank: `depleted` first (a hard exclusion), then `shortfallScore` ascending, then `netCost`;
 * an exact cost tie ranks the current target first, since moving saves nothing.
 * Shortfall ranks rather than filters, so a household with a small shortfall year still gets one.
 */
const compareCandidates =
  (currentTarget: number | null) =>
  (a: BracketOptimizerCandidate, b: BracketOptimizerCandidate): number => {
    if (a.depleted !== b.depleted) return a.depleted ? 1 : -1;
    if (Math.abs(a.shortfallScore - b.shortfallScore) > SHORTFALL_TIE_TOLERANCE)
      return a.shortfallScore - b.shortfallScore;
    if (a.netCost !== b.netCost) return a.netCost - b.netCost;
    return (
      Number(b.target === currentTarget) - Number(a.target === currentTarget)
    );
  };

/**
 * Searches the household's own marginal bracket rates for the `rothBracketTarget` minimizing
 * lifetime tax (plus the terminal penalty) while funding spending through end of plan.
 * One `calculateProjection` per candidate rate (typically 3-5).
 */
export function optimizeRothBracketTarget(
  input: ProjectionInput,
): BracketOptimizerResult {
  const currentTarget =
    input.decumulationDefaults.distributionTaxRates.rothBracketTarget ?? null;
  const rates = candidateRates(input);

  const candidates = rates
    .map((target) => {
      const candidateInput = buildCandidateInput(input, target);
      const result = calculateProjection(candidateInput);
      return scoreCandidate(target, result);
    })
    .sort(compareCandidates(currentTarget));

  const best = candidates[0];
  const recommendedTarget =
    best === undefined || best.depleted || best.target === currentTarget
      ? null
      : best.target;

  return { recommendedTarget, currentTarget, candidates };
}
