/** A Simulation run cut into contiguous trial ranges, each run on its own, and joined in trial order. */
import { trialSetup } from "./monte-carlo";
import { runTrials, type TrialRecords } from "./trial-run";
import type { MonteCarloInput, TrialRange } from "./monte-carlo.types";
import { sumBy } from "../../utils/math";

/** `numTrials` cut into at most `parts` contiguous ranges, in order, their sizes within one trial. */
export function trialChunks(numTrials: number, parts: number): TrialRange[] {
  const count = Math.max(1, Math.min(parts, numTrials));
  return Array.from({ length: count }, (_, i) => ({
    from: Math.floor((i * numTrials) / count),
    to: Math.floor(((i + 1) * numTrials) / count),
  }));
}

/** One range's trials, recorded as the whole run records them (each trial's seed is the run's
 *  plus its index, so a trial draws the same wherever it runs). */
export function runTrialChunk(
  input: MonteCarloInput,
  range: TrialRange,
  onProgress?: (done: number, total: number) => void,
): TrialRecords {
  return runTrials(trialSetup(input, []), onProgress, range);
}

/**
 * The ranges' records, given in range order, joined into the whole run's: every per-trial list in
 * trial order, the counts summed, and what every range computes from the input alone taken once.
 */
export function mergeTrialRecords(
  parts: readonly TrialRecords[],
): TrialRecords {
  const first = parts[0];
  if (!first) throw new Error("mergeTrialRecords needs at least one part");
  const trials = <T>(pick: (part: TrialRecords) => readonly T[]) =>
    parts.flatMap(pick);
  const years = (pick: (part: TrialRecords) => readonly number[][]) =>
    pick(first).map((_, year) => parts.flatMap((part) => pick(part)[year]!));
  const sum = (pick: (part: TrialRecords) => number) => sumBy(parts, pick);
  return {
    deterministicProjection: first.deterministicProjection,
    startAge: first.startAge,
    numYears: first.numYears,
    numDecumulationYears: first.numDecumulationYears,
    spending: first.spending,
    firstRetiredIndex: first.firstRetiredIndex,
    sustainableIndex: first.sustainableIndex,
    balancesByYear: years((part) => part.balancesByYear),
    balancesTodayByYear: years((part) => part.balancesTodayByYear),
    returnsByYear: years((part) => part.returnsByYear),
    inflationRatesByYear: years((part) => part.inflationRatesByYear),
    raisesByYear: years((part) => part.raisesByYear),
    priceLevelsByYear: years((part) => part.priceLevelsByYear),
    stratRatiosByDecumulationYear: years(
      (part) => part.stratRatiosByDecumulationYear,
    ),
    budgetRatiosByDecumulationYear: years(
      (part) => part.budgetRatiosByDecumulationYear,
    ),
    terminalBalances: trials((part) => part.terminalBalances),
    terminalBalancesToday: trials((part) => part.terminalBalancesToday),
    hadPenaltyAvoidedShortfall: trials(
      (part) => part.hadPenaltyAvoidedShortfall,
    ),
    trialSucceeded: trials((part) => part.trialSucceeded),
    penaltyAvoidedShortfallAmountsPV: trials(
      (part) => part.penaltyAvoidedShortfallAmountsPV,
    ),
    failureAges: trials((part) => part.failureAges),
    failureReasonCounts: {
      depleted: sum((part) => part.failureReasonCounts.depleted),
      penaltyGap: sum((part) => part.failureReasonCounts.penaltyGap),
      shortfall: sum((part) => part.failureReasonCounts.shortfall),
    },
    sustainableWithdrawals: trials((part) => part.sustainableWithdrawals),
    sustainableWithdrawalsPV: trials((part) => part.sustainableWithdrawalsPV),
    spendingStableCount: sum((part) => part.spendingStableCount),
    budgetStableCount: sum((part) => part.budgetStableCount),
    gkAnchorRates: trials((part) => part.gkAnchorRates),
  };
}
