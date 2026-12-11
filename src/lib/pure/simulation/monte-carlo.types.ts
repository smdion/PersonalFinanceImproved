// Monte Carlo simulation types.

import type { PlanFailureReason } from "../retirement/plan-outcome";
import type { ProjectionInput, ProjectionResult } from "../engine/types/index";

/** A year's values across the trials: the median and the middle half. */
export type MiddleHalf = { p25: number; p50: number; p75: number };

/** Per-year percentile band for fan chart rendering. */
export type MonteCarloPercentileBand = {
  year: number;
  age: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  mean: number;
  /** What this year's return was drawn from (the glide path at this age).
   *  Absent with no asset classes, and on a cached older result. */
  assumptions?: {
    expectedReturn: number;
    volatility: number;
    /** This year's drawn return across the trials. */
    drawnReturn: MiddleHalf;
    /** With inflation risk: each year's draw has this spread, and prices at
     *  this year against today landed in this range across the trials. */
    inflation?: {
      stdDev: number;
      priceLevel: MiddleHalf;
      /** This year's drawn inflation across the trials. */
      rate: MiddleHalf;
      /** The spending raise drawn, only with a raise strategy, in retirement years. */
      raise?: MiddleHalf;
    };
    /** Retirement years on Guyton-Klinger: the rate each trial anchored on
     *  (it's held from then on, so it's the same every year). */
    gkAnchorRange?: { p25: number; p75: number };
  };
  /** % of trials whose ratio fell below SIMULATION_SPENDING_STABILITY_THRESHOLD in THIS year,
   *  only on `spendingStabilityBands` entries: says which years breach when the percentile
   *  bands stay flat. */
  breachRate?: number;
};

/** Summary statistics for a distribution of outcomes. */
export type DistributionSummary = {
  min: number;
  p5: number;
  p10: number;
  p25: number;
  median: number;
  p75: number;
  p90: number;
  p95: number;
  max: number;
  mean: number;
  stdDev: number;
};

/** Input to the Monte Carlo simulation. */
export type MonteCarloInput = {
  /** The base engine input (deterministic scenario). */
  engineInput: ProjectionInput;

  /** Number of simulation trials (default 1000). */
  numTrials: number;
  /** Seed for reproducibility; every caller passes one. */
  seed: number;

  /** Asset class parameters for return modeling. */
  assetClasses: {
    id: number;
    name: string;
    meanReturn: number;
    stdDev: number;
  }[];

  /** Correlation data between asset classes. */
  correlations: {
    classAId: number;
    classBId: number;
    correlation: number;
  }[];

  /** Glide path: allocation by age (sorted by age ascending). */
  glidePath: {
    age: number;
    allocations: Record<number, number>;
  }[];

  /** Optional inflation randomization: each year's inflation varies by
   *  this spread around the plan's own inflation rate
   *  (`engineInput.inflationRate`), through the engine's inflation path. */
  inflationRisk?: {
    stdDev: number;
  };

  /** Min return clamp per year (default -0.5 = max 50% loss). */
  returnClampMin?: number;
  /** Max return clamp per year (default 1.0 = max 100% gain). */
  returnClampMax?: number;
};

/** Full result from a Monte Carlo simulation. */
export type MonteCarloResult = {
  /** Share of trials the plan judge passes (assessPlan): retirement money lasts and no year's
   *  spending falls short by more than the materiality floor (SHORTFALL_MATERIALITY). */
  successRate: number;
  /** % of trials where withdrawals stayed ≥75% of initial inflation-adjusted withdrawal in every decumulation year. */
  spendingStabilityRate: number;
  /** % of trials where withdrawals stayed ≥75% of the user's retirement budget (inflation-adjusted) in every decumulation year. */
  budgetStabilityRate: number;
  /** % of trials that failed because `avoidPenalizedWithdrawals` left a year's need unfunded
   *  (savings out of reach before 59½), as opposed to running out of money. */
  penaltyAvoidedShortfallRate: number;
  /** Median total shortfall (today's dollars) among only the penalty-avoided-shortfall trials:
   *  roughly how much more penalty-free money would close the gap. 0 when the rate is 0. */
  medianPenaltyAvoidedShortfallPV: number;
  /** 50th percentile terminal balance. */
  medianEndBalance: number;
  /** Average terminal balance. */
  meanEndBalance: number;

  /** Percentile bands for fan chart (one entry per projection year). */
  percentileBands: MonteCarloPercentileBand[];

  /** The deterministic projection (current engine output) for comparison. */
  deterministicProjection: ProjectionResult;

  /** Distribution of key outcomes. */
  distributions: {
    terminalBalance: DistributionSummary;
    /** Age each failing trial first fell short (assessPlan); null when
     *  fewer than 5% of trials fail. */
    failureAge: DistributionSummary | null;
    sustainableWithdrawal: DistributionSummary;
    /** Sustainable withdrawal deflated to today's dollars. */
    sustainableWithdrawalPV: DistributionSummary;
  };

  /** Share of all trials failing for each reason (sums to 1 − successRate). */
  failureReasonRates: Record<PlanFailureReason, number>;

  /** Worst-case analysis. */
  worstCase: {
    /** The whole age by which 5% of all trials have failed; null while fewer than 5% fail. */
    p5FailureAge: number | null;
    p5EndBalance: number;
  };

  /** The dollar outcomes in today's dollars, each trial deflated by its own inflation before
   *  the percentiles. Today's-dollar views read these, never nominal deflated at the plan rate. */
  today: {
    percentileBands: MonteCarloPercentileBand[];
    terminalBalance: DistributionSummary;
    medianEndBalance: number;
    p5EndBalance: number;
  };

  /** Spending stability percentile bands as ratios to baseline (p25=0.82: the 25th percentile
   *  spent 82% of baseline). Null when there are no decumulation years. */
  spendingStabilityBands: {
    /** Bands for vs-Strategy ratio (withdrawal / the year's strategy baseline, strategyBaselines). */
    stratRatio: MonteCarloPercentileBand[];
    /** Bands for vs-Budget ratio (withdrawal / retirement budget inflation-adjusted). Null when no budget set. */
    budgetRatio: MonteCarloPercentileBand[] | null;
  } | null;

  /** Metadata. */
  numTrials: number;
  computeTimeMs: number;
  warnings: string[];
};

/** Trials `from` to `to - 1` of a run, by index (trial-chunks.ts splits a run into these). */
export type TrialRange = { from: number; to: number };

/** What every trial runs on, fixed before the first one (monte-carlo.ts's trialSetup). */
export type TrialSetup = {
  engineInput: ProjectionInput;
  numTrials: number;
  assetClasses: MonteCarloInput["assetClasses"];
  glidePath: MonteCarloInput["glidePath"];
  inflationRisk: MonteCarloInput["inflationRisk"];
  seed: number;
  clampMin: number;
  clampMax: number;
  strategyUsesRaise: boolean;
  correlationMatrix: number[][];
  choleskyL: number[][];
};
