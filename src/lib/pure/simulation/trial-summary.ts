/** What the Simulation's trials add up to: percentiles, bands and rates. */
import { blendedReturnStats } from "./random";
import type {
  MonteCarloPercentileBand,
  TrialSetup,
  DistributionSummary,
} from "./monte-carlo.types";
import type { TrialRecords } from "./trial-run";
import { sumBy, safeDivide } from "../../utils/math";
import { SIMULATION_SPENDING_STABILITY_THRESHOLD } from "../../constants";

/** Extract the percentile value from a sorted array. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (index - lo) * (sorted[hi]! - sorted[lo]!);
}

/** Compute summary statistics for a distribution. */
export function computeDistribution(values: number[]): DistributionSummary {
  if (values.length === 0) {
    return {
      min: 0,
      p5: 0,
      p10: 0,
      p25: 0,
      median: 0,
      p75: 0,
      p90: 0,
      p95: 0,
      max: 0,
      mean: 0,
      stdDev: 0,
    };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sumBy(values, (v) => v) / values.length;
  const variance = sumBy(values, (v) => (v - mean) ** 2) / values.length;

  return {
    min: sorted[0]!,
    p5: percentile(sorted, 5),
    p10: percentile(sorted, 10),
    p25: percentile(sorted, 25),
    median: percentile(sorted, 50),
    p75: percentile(sorted, 75),
    p90: percentile(sorted, 90),
    p95: percentile(sorted, 95),
    max: sorted[sorted.length - 1]!,
    mean,
    stdDev: Math.sqrt(variance),
  };
}

export function balanceBands(setup: TrialSetup, records: TrialRecords) {
  const { inflationRisk, engineInput } = setup;
  const { startAge, numYears, gkAnchorRates } = records;
  const sortedAnchors = [...gkAnchorRates].sort((a, b) => a - b);
  const gkAnchorRange =
    sortedAnchors.length > 0
      ? {
          p25: percentile(sortedAnchors, 25),
          p75: percentile(sortedAnchors, 75),
        }
      : null;

  const assumptionsFor = (yearIndex: number) => {
    const stats = blendedReturnStats(
      setup.assetClasses,
      setup.correlationMatrix,
      setup.glidePath,
      startAge + yearIndex,
    );
    if (!stats) return {};
    const levels = [...(records.priceLevelsByYear[yearIndex] ?? [])].sort(
      (a, b) => a - b,
    );
    const inflation =
      inflationRisk && inflationRisk.stdDev > 0 && levels.length > 0
        ? {
            stdDev: inflationRisk.stdDev,
            priceLevel: {
              p25: percentile(levels, 25),
              p50: percentile(levels, 50),
              p75: percentile(levels, 75),
            },
          }
        : undefined;
    const retired = yearIndex >= records.firstRetiredIndex;
    return {
      assumptions: {
        ...stats,
        ...(inflation ? { inflation } : {}),
        ...(gkAnchorRange && retired ? { gkAnchorRange } : {}),
      },
    };
  };

  // Aggregate into percentile bands
  const percentileBands: MonteCarloPercentileBand[] = [];
  for (let yearIndex = 0; yearIndex < numYears; yearIndex++) {
    const balances = records.balancesByYear[yearIndex]!;
    if (balances.length === 0) continue;
    const sorted = [...balances].sort((a, b) => a - b);
    const mean = sumBy(balances, (v) => v) / balances.length;

    percentileBands.push({
      year: engineInput.asOfDate.getFullYear() + yearIndex,
      age: startAge + yearIndex,
      p5: percentile(sorted, 5),
      p10: percentile(sorted, 10),
      p25: percentile(sorted, 25),
      p50: percentile(sorted, 50),
      p75: percentile(sorted, 75),
      p90: percentile(sorted, 90),
      p95: percentile(sorted, 95),
      mean,
      ...assumptionsFor(yearIndex),
    });
  }

  // The same bands in today's dollars — each trial deflated before sorting.
  const percentileBandsToday: MonteCarloPercentileBand[] = [];
  for (let yearIndex = 0; yearIndex < numYears; yearIndex++) {
    const balances = records.balancesTodayByYear[yearIndex]!;
    if (balances.length === 0) continue;
    const sorted = [...balances].sort((a, b) => a - b);
    percentileBandsToday.push({
      year: engineInput.asOfDate.getFullYear() + yearIndex,
      age: startAge + yearIndex,
      p5: percentile(sorted, 5),
      p10: percentile(sorted, 10),
      p25: percentile(sorted, 25),
      p50: percentile(sorted, 50),
      p75: percentile(sorted, 75),
      p90: percentile(sorted, 90),
      p95: percentile(sorted, 95),
      mean: sumBy(balances, (v) => v) / balances.length,
      ...assumptionsFor(yearIndex),
    });
  }

  return { percentileBands, percentileBandsToday };
}

/** Spending stability ratio bands, one per retirement year that spends, labelled by its year and
 *  age from the first one (`records.spending`). */
export function stabilityBands(records: TrialRecords) {
  const first = records.spending[0];
  if (!first) return { spendingStabilityBands: null };
  const { age: retirementStartAge, year: retirementStartYear } = first;

  // One band per spending year, from its trials' ratios (yearRatio).
  const bandsOf = (byYear: number[][]) =>
    byYear.flatMap((ratios, di): MonteCarloPercentileBand[] => {
      if (ratios.length === 0) return [];
      const sorted = [...ratios].sort((a, b) => a - b);
      const breaches = ratios.filter(
        (r) => r < SIMULATION_SPENDING_STABILITY_THRESHOLD,
      ).length;
      return [
        {
          year: retirementStartYear + di,
          age: retirementStartAge + di,
          p5: percentile(sorted, 5),
          p10: percentile(sorted, 10),
          p25: percentile(sorted, 25),
          p50: percentile(sorted, 50),
          p75: percentile(sorted, 75),
          p90: percentile(sorted, 90),
          p95: percentile(sorted, 95),
          mean: sumBy(ratios, (v) => v) / ratios.length,
          breachRate: breaches / ratios.length,
        },
      ];
    });
  const stratRatioBands = bandsOf(records.stratRatiosByDecumulationYear);
  const budgetRatioBands = bandsOf(records.budgetRatiosByDecumulationYear);

  const spendingStabilityBands =
    stratRatioBands.length > 0
      ? {
          stratRatio: stratRatioBands,
          budgetRatio: budgetRatioBands.length > 0 ? budgetRatioBands : null,
        }
      : null;

  return { spendingStabilityBands };
}

export function trialOutcomes(records: TrialRecords, numTrials: number) {
  const {
    terminalBalances,
    failureAges,
    failureReasonCounts,
    terminalBalancesToday,
  } = records;
  // Median total shortfall (today's dollars) among only the trials that hit one: how much
  // more penalty-free money would close the gap.
  const shortfallAmountsAmongAffected = records.penaltyAvoidedShortfallAmountsPV
    .filter((_, i) => records.hadPenaltyAvoidedShortfall[i])
    .sort((a, b) => a - b);
  const medianPenaltyAvoidedShortfallPV =
    shortfallAmountsAmongAffected.length > 0
      ? percentile(shortfallAmountsAmongAffected, 50)
      : 0;

  // Spending stability: % of trials where withdrawals met ≥75% of initial (inflation-adjusted)
  const spendingStabilityRate = safeDivide(
    records.spendingStableCount,
    numTrials,
    0,
  );

  // Budget stability: same metric but against user's retirement budget
  const budgetStabilityRate = safeDivide(
    records.budgetStableCount,
    numTrials,
    0,
  );

  // Terminal balance stats
  const sortedTerminal = [...terminalBalances].sort((a, b) => a - b);
  const medianEndBalance = percentile(sortedTerminal, 50);
  const meanEndBalance =
    sumBy(terminalBalances, (v) => v) / Math.max(terminalBalances.length, 1);

  // Failure age distribution (null if fewer than 5% of trials fail)
  const failureAgeDist =
    failureAges.length >= numTrials * 0.05
      ? computeDistribution(failureAges)
      : null;

  const p5EndBalance = percentile(sortedTerminal, 5);
  const sortedTerminalToday = [...terminalBalancesToday].sort((a, b) => a - b);
  const sortedFailures = [...failureAges].sort((a, b) => a - b);
  const atFivePercent = sortedFailures[Math.ceil(numTrials * 0.05) - 1];
  const p5FailureAge =
    atFivePercent === undefined ? null : Math.floor(atFivePercent);
  const failureReasonRates = {
    depleted: safeDivide(failureReasonCounts.depleted, numTrials, 0),
    penaltyGap: safeDivide(failureReasonCounts.penaltyGap, numTrials, 0),
    shortfall: safeDivide(failureReasonCounts.shortfall, numTrials, 0),
  };

  return {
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
  };
}
