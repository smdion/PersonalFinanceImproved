/** Advisor report risk / simulation section. Pure: percentile bands are shaped here for a
 *  static, print-safe SVG (no chart library at print time). */
import { SIMULATION_CONFIDENCE_THRESHOLD } from "@/lib/constants";
import type { MonteCarloResult } from "@/lib/pure/simulation/monte-carlo.types";
import { strategyStabilityGap } from "@/lib/pure/simulation/strategy-stability-gap";
import { formatCurrency, formatPercent } from "@/lib/utils/format";

/** A success rate as a whole percent, rounded down, so a rate below the bar never prints as it. */
export function formatSuccessPercent(rate: number): string {
  return formatPercent(Math.floor(rate * 100 + 1e-9) / 100, 0);
}

export interface RiskNarrative {
  successRateNarrative: string;
  worstCaseNarrative: string;
  /** Present when the hero's alert is: many trials last yet cut a year deeply (strategyStabilityGap). */
  spendingStabilityNarrative?: string;
}

export function buildRiskNarrative(mcResult: MonteCarloResult): RiskNarrative {
  const successPercent = formatSuccessPercent(mcResult.successRate);
  const barPercent = formatPercent(SIMULATION_CONFIDENCE_THRESHOLD, 0);
  const onTrack = mcResult.successRate >= SIMULATION_CONFIDENCE_THRESHOLD;

  const successRateNarrative = onTrack
    ? `This report tested your projection against many different sequences of market returns. Your projection succeeded — meaning every retirement year was funded — in ${successPercent} of those trials. This is a strong result: most plans that succeed less than ${barPercent} of the time have a real, addressable weak point.`
    : `This report tested your projection against many different sequences of market returns. Your projection succeeded — meaning every retirement year was funded — in only ${successPercent} of those trials. This is below the ${barPercent} threshold this report treats as "on track," and is worth addressing rather than relying on the single middle-of-the-road projection shown elsewhere in this report.`;

  const worstCase = mcResult.worstCase;
  let worstCaseNarrative: string;
  if (worstCase.p5FailureAge != null) {
    worstCaseNarrative = `In the worst 5% of market conditions this report tested, your projection falls short by age ${worstCase.p5FailureAge}. This is the kind of outcome a genuinely bad decade of market returns — not a typical one — could produce.`;
  } else {
    // Today's dollars from the Simulation itself — each trial deflated by
    // its own inflation (deflating the nominal figure at the base year was
    // a no-op that printed future dollars as today's).
    const p5Balance = formatCurrency(mcResult.today.p5EndBalance);
    worstCaseNarrative = `Even in the worst 5% of market conditions this report tested, your retirement money was not projected to run out — ending with roughly ${p5Balance} (today's dollars) at the end of the projection in that scenario.`;
  }

  const gap = strategyStabilityGap(mcResult);
  const spendingStabilityNarrative = gap.alert
    ? `In about ${formatPercent(gap.share, 0)} of trials your money lasts, yet at least one year's withdrawal falls more than 25% below your strategy's own target for that year. Those trials count as successes, so this is worth knowing on its own.`
    : undefined;

  return {
    successRateNarrative,
    worstCaseNarrative,
    spendingStabilityNarrative,
  };
}

export interface RiskBandPoint {
  year: number;
  age: number;
  low: number;
  high: number;
  median: number;
}

/** Percentile bands for the print SVG: p10-p90 shaded, p50 as the line (the interactive
 *  fan chart's default band, fixed). */
export function buildRiskBandPoints(
  mcResult: MonteCarloResult,
): RiskBandPoint[] {
  // Today's dollars (the report's), deflated per trial by the Simulation.
  return mcResult.today.percentileBands.map((b) => ({
    year: b.year,
    age: b.age,
    low: b.p10,
    high: b.p90,
    median: b.p50,
  }));
}
