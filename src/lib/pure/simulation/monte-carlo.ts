/**
 * Retirement Simulation: calculateProjection() × N trials, each with its own sequence of returns
 * drawn from correlated log-normal asset-class distributions along a glide path, aggregated into
 * percentile bands for the fan chart.
 */
import {
  choleskyDecomposition,
  choleskyFactor,
  buildCorrelationMatrix,
  type GlidePathEntry,
} from "./random";
import { correlationWarnings } from "./correlation-pairs";
import {
  SIMULATION_NOT_CONFIGURED_MESSAGE,
  type SimulationNotConfigured,
} from "./not-configured";
import type {
  MonteCarloInput,
  MonteCarloResult,
  TrialSetup,
} from "./monte-carlo.types";
import {
  percentile,
  computeDistribution,
  balanceBands,
  stabilityBands,
  trialOutcomes,
} from "./trial-summary";
import { runTrials, type TrialRecords } from "./trial-run";
import { sumBy, safeDivide } from "../../utils/math";
import {
  SIMULATION_RETURN_CLAMP_MIN,
  SIMULATION_RETURN_CLAMP_MAX,
} from "../../constants";
import {
  STRATEGY_IF_UNKNOWN,
  runningStrategyConfig,
} from "../../config/stored-withdrawal-strategy";

/** How far a glide-path age's active-class weights may sum from 100%. */
export const GLIDE_PATH_WEIGHT_TOLERANCE = 0.001;

/**
 * The one check for whether a Simulation can run (null when it can). `preset.found` false is a
 * named preset the database lacks (never run Custom's mix under its name); null means no preset.
 * Only active `assetClasses` count toward a glide-path age's weights and the correlation matrix.
 */
export function simulationNotConfigured(
  preset: { found: boolean } | null,
  assetClasses: readonly { id: number }[],
  glidePath: readonly GlidePathEntry[],
  correlations: MonteCarloInput["correlations"],
): SimulationNotConfigured | null {
  if (preset && !preset.found) return "no_presets";
  if (assetClasses.length === 0) return "no_asset_classes";
  if (glidePath.length === 0) return "no_glide_path";
  const active = new Set(assetClasses.map((c) => c.id));
  const sums = glidePath.map((g) =>
    sumBy(
      Object.entries(g.allocations).filter(([id]) => active.has(Number(id))),
      ([, w]) => w,
    ),
  );
  if (sums.every((w) => w <= 0)) return "no_glide_path";
  if (!choleskyFactor(buildCorrelationMatrix(assetClasses, correlations)))
    return "correlations_not_psd";
  if (sums.some((w) => Math.abs(w - 1) > GLIDE_PATH_WEIGHT_TOLERANCE))
    return "glide_path_mismatch";
  return null;
}

/** Thrown by calculateMonteCarlo when it can't run; callers check
 *  simulationNotConfigured first and show the state instead. */
export class SimulationNotConfiguredError extends Error {
  constructor(readonly reason: SimulationNotConfigured) {
    super(SIMULATION_NOT_CONFIGURED_MESSAGE[reason]);
    this.name = "SimulationNotConfiguredError";
  }
}

/**
 * Runs the Simulation: per trial, correlated log-normal returns (and optionally inflation around
 * the household's rates) through calculateProjection(), then percentile bands. `onProgress` runs
 * every ~2% of trials, in-process.
 */
export function calculateMonteCarlo(
  input: MonteCarloInput,
  onProgress?: (done: number, total: number) => void,
): MonteCarloResult {
  const startTime = performance.now();
  const records = runTrials(trialSetup(input, []), onProgress);
  return summarizeMonteCarlo(input, records, startTime);
}

/** The Simulation's figures from all its trials' records, in trial order (trial-chunks.ts). */
export function summarizeMonteCarlo(
  input: MonteCarloInput,
  records: TrialRecords,
  startTime: number,
): MonteCarloResult {
  const warnings: string[] = [];
  const setup = trialSetup(input, warnings);
  const { numTrials } = setup;
  const {
    deterministicProjection,
    terminalBalances,
    terminalBalancesToday,
    hadPenaltyAvoidedShortfall,
    trialSucceeded,
    sustainableWithdrawals,
    sustainableWithdrawalsPV,
  } = records;
  const { percentileBands, percentileBandsToday } = balanceBands(
    setup,
    records,
  );
  const { spendingStabilityBands } = stabilityBands(records);
  // Success rate: % of trials the plan judge passes (assessPlan).
  const successCount = trialSucceeded.filter(Boolean).length;
  const successRate = safeDivide(successCount, numTrials, 0);

  // The share of trials that failed on a penalty gap: "can't legally reach the money before
  // 59½", as against "ran out", which successRate alone conflates.
  const penaltyAvoidedShortfallCount =
    hadPenaltyAvoidedShortfall.filter(Boolean).length;
  const penaltyAvoidedShortfallRate = safeDivide(
    penaltyAvoidedShortfallCount,
    numTrials,
    0,
  );

  const {
    medianPenaltyAvoidedShortfallPV,
    spendingStabilityRate,
    budgetStabilityRate,
    medianEndBalance,
    meanEndBalance,
    failureAgeDist,
    p5EndBalance,
    sortedTerminalToday,
    p5FailureAge,
    failureReasonRates,
  } = trialOutcomes(records, numTrials);

  const computeTimeMs = Math.round(performance.now() - startTime);

  return {
    successRate,
    spendingStabilityRate,
    budgetStabilityRate,
    penaltyAvoidedShortfallRate,
    medianPenaltyAvoidedShortfallPV,
    spendingStabilityBands,
    medianEndBalance,
    meanEndBalance,
    percentileBands,
    deterministicProjection,
    distributions: {
      terminalBalance: computeDistribution(terminalBalances),
      failureAge: failureAgeDist,
      sustainableWithdrawal: computeDistribution(sustainableWithdrawals),
      sustainableWithdrawalPV: computeDistribution(sustainableWithdrawalsPV),
    },
    failureReasonRates,
    worstCase: {
      p5FailureAge,
      p5EndBalance,
    },
    today: {
      percentileBands: percentileBandsToday,
      terminalBalance: computeDistribution(terminalBalancesToday),
      medianEndBalance: percentile(sortedTerminalToday, 50),
      p5EndBalance: percentile(sortedTerminalToday, 5),
    },
    numTrials,
    computeTimeMs,
    warnings,
  };
}

export function trialSetup(
  input: MonteCarloInput,
  warnings: string[],
): TrialSetup {
  const {
    engineInput,
    numTrials,
    assetClasses,
    correlations,
    glidePath,
    inflationRisk,
  } = input;
  const clampMin = input.returnClampMin ?? SIMULATION_RETURN_CLAMP_MIN;
  const clampMax = input.returnClampMax ?? SIMULATION_RETURN_CLAMP_MAX;

  // Whether the stability baseline grows by the engine's raise or by the trial's inflation.
  const { laterYears } = runningStrategyConfig(
    engineInput.decumulationDefaults.withdrawalStrategy ?? STRATEGY_IF_UNKNOWN,
  ).spendingRule;

  // Nothing to draw returns from, or correlations no returns can have. (A mix
  // off 100% is refused by the routers, which check the household's own glide path.)
  const notConfigured = simulationNotConfigured(
    null,
    assetClasses,
    glidePath,
    correlations,
  );
  if (notConfigured && notConfigured !== "glide_path_mismatch")
    throw new SimulationNotConfiguredError(notConfigured);

  warnings.push(...correlationWarnings(assetClasses, correlations));

  const correlationMatrix = buildCorrelationMatrix(assetClasses, correlations);
  const choleskyL = choleskyDecomposition(correlationMatrix);

  return {
    engineInput,
    numTrials,
    assetClasses,
    glidePath,
    inflationRisk,
    seed: input.seed,
    clampMin,
    clampMax,
    strategyUsesRaise: laterYears === "raise",
    correlationMatrix,
    choleskyL,
  };
}
