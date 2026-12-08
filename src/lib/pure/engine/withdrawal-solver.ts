/**
 * Withdrawal tax gross-up: sizes the year's withdrawal against its own tax cost via
 * the real routeRmdFirst (the RMD drawn first) + computeTaxFromSlots. Its own file to avoid
 * an import cycle; conversions are applied after the draw (decumulation-year.ts).
 */
import { roundToCents } from "../../utils/math";
import { evaluateAtOwnSS, prepareSolverYear } from "./withdrawal-trial";
import type { SolverYear, TaxEstimationInput } from "./withdrawal-trial";
import type {
  SolverFigures,
  TaxEstimationResult,
} from "./types/withdrawal-solver";
import {
  RESIDUAL_TOLERANCE,
  deliveredOf,
  proceedsOf,
  searchGrossUp,
  type Trial as SearchTrial,
} from "./gross-up-search";

/** The first trial's flat 85% share (a seed, not the statutory tier-2 rate). */
const FIRST_TRIAL_SS_SHARE = 0.85;

type Trial = SearchTrial<ReturnType<typeof evaluateAtOwnSS>>;

function withStatus(figures: SolverFigures, shortfall: number) {
  return shortfall > RESIDUAL_TOLERANCE
    ? { ...figures, status: "capped" as const, shortfall }
    : { ...figures, status: "met" as const };
}

/** Fixed gross withdrawal (SS on top): no solving. The after-tax need comes from the
 *  full amount, so running out shows; the shortfall is the amount less what left
 *  the portfolio. */
function fixedWithdrawalEstimate(
  year: SolverYear,
  amount: number,
): TaxEstimationResult {
  const { ssIncome, totalBalance } = year.input;
  const W = roundToCents(Math.max(0, Math.min(amount, totalBalance)));
  const evalResult = evaluateAtOwnSS(W, ssIncome * FIRST_TRIAL_SS_SHARE, year);
  const taxableSS = evalResult.routedWithSS;
  const effectiveTaxRate = W > 0 ? evalResult.totalCost / W : 0;
  const derivedAfterTaxNeed = roundToCents(
    Math.max(0, amount * (1 - Math.min(1, effectiveTaxRate))),
  );
  const shortfall = roundToCents(amount - deliveredOf({ W, e: evalResult }));
  const figures = {
    taxableSS,
    estimatedTax: evalResult.taxCost,
    estimatedPenalty: evalResult.penaltyCost,
    effectiveTaxRate,
    // Nothing is grossed up: the withdrawal is the amount.
    grossUpFactor: 1,
    grossedUpNeed: shortfall > RESIDUAL_TOLERANCE ? roundToCents(amount) : W,
    targetWithdrawal: W,
    derivedAfterTaxNeed,
  };
  return withStatus(figures, shortfall);
}

/** The need's gross-up through `searchGrossUp` (gross-up-search.ts), each trial
 *  evaluated at its own taxable SS from the last trial's. */
export function estimateWithdrawalTaxCost(
  input: TaxEstimationInput,
): TaxEstimationResult {
  const { ssIncome, totalBalance, taxRates } = input;
  const year = prepareSolverYear(input);
  if (input.fixedGrossWithdrawal !== undefined)
    return fixedWithdrawalEstimate(year, input.fixedGrossWithdrawal);
  const { afterTaxNeed } = input;
  const shouldGrossUp = taxRates.grossUpForTaxes !== false;

  const residualOf = (t: Trial) => roundToCents(afterTaxNeed - proceedsOf(t));

  // At W = need the proceeds can't exceed the need (cost is never
  // negative), so this first trial under-delivers or converges.
  const W0 = roundToCents(Math.max(0, Math.min(afterTaxNeed, totalBalance)));
  let trial: Trial = {
    W: W0,
    e: evaluateAtOwnSS(W0, ssIncome * FIRST_TRIAL_SS_SHARE, year),
  };
  if (shouldGrossUp)
    trial = searchGrossUp(afterTaxNeed, totalBalance, trial, (W, from) =>
      evaluateAtOwnSS(W, from.taxableSS, year),
    );

  const targetWithdrawal = trial.W;
  const totalCost = trial.e.totalCost;
  // Reporting only: grossUpFactor/effectiveTaxRate/grossedUpNeed come from the
  // accepted evaluation and don't drive targetWithdrawal.
  const effectiveTaxRate =
    afterTaxNeed > 0 ? totalCost / (afterTaxNeed + totalCost) : 0;
  const grossUpFactor =
    shouldGrossUp && effectiveTaxRate < 1 ? 1 / (1 - effectiveTaxRate) : 1;
  // Without gross-up the need is withdrawn as is: short only of what the
  // pool or the router couldn't deliver.
  const shortfall = shouldGrossUp
    ? residualOf(trial)
    : roundToCents(afterTaxNeed - deliveredOf(trial));
  // Short, the target is what the balance allowed; the need is priced at the accepted rate.
  const grossedUpNeed =
    shortfall > RESIDUAL_TOLERANCE
      ? Math.max(targetWithdrawal, roundToCents(afterTaxNeed * grossUpFactor))
      : targetWithdrawal;

  const figures = {
    taxableSS: trial.e.routedWithSS,
    estimatedTax: trial.e.taxCost,
    estimatedPenalty: trial.e.penaltyCost,
    effectiveTaxRate,
    grossUpFactor,
    grossedUpNeed,
    targetWithdrawal,
  };
  return withStatus(figures, shortfall);
}
