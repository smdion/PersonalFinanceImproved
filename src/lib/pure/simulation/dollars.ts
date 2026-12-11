/**
 * The Simulation's dollar outcomes in the dollars a view shows. Today's dollars come from the
 * Simulation itself (each trial deflated by its own inflation before the percentiles), never a
 * simulated figure deflated at the plan's fixed rate. Nominal is the engine's own output.
 */
import type {
  DistributionSummary,
  MonteCarloPercentileBand,
  MonteCarloResult,
} from "@/lib/pure/simulation/monte-carlo.types";
import type { DollarBasis } from "@/lib/config/enum-values";
import { clampInflationRate } from "@/lib/pure/simulation/inflation-rate";

export function simulationDollars(
  result: Pick<
    MonteCarloResult,
    "percentileBands" | "distributions" | "medianEndBalance" | "worstCase"
  > & { today: MonteCarloResult["today"] },
  mode: DollarBasis,
): {
  percentileBands: MonteCarloPercentileBand[];
  terminalBalance: DistributionSummary;
  medianEndBalance: number;
  p5EndBalance: number;
} {
  return mode === "real"
    ? result.today
    : {
        percentileBands: result.percentileBands,
        terminalBalance: result.distributions.terminalBalance,
        medianEndBalance: result.medianEndBalance,
        p5EndBalance: result.worstCase.p5EndBalance,
      };
}

/** A year's price index against `baseYear`: 1 at or before it. */
export type Deflator = {
  readonly baseYear: number;
  readonly indexOf: (year: number) => number;
};

/** The plan's flat inflation rate, held as the engine holds it, compounded
 *  from `baseYear`. */
export function flatDeflator(
  baseYear: number,
  annualInflation: number,
): Deflator {
  const rate = clampInflationRate(annualInflation);
  return {
    baseYear,
    indexOf: (year) =>
      year > baseYear ? Math.pow(1 + rate, year - baseYear) : 1,
  };
}

/** Today's $ from a run's first year, its as-of year; with no run, figures stay as they are. */
export function runDeflator(
  firstYear: number | null | undefined,
  annualInflation: number,
): Deflator {
  return flatDeflator(firstYear ?? Number.POSITIVE_INFINITY, annualInflation);
}

/** A `year` figure in the deflator's base-year dollars. */
export function toTodaysDollars(
  value: number,
  year: number,
  deflator: Deflator,
): number {
  return value / deflator.indexOf(year);
}
