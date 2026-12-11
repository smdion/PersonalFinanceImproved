/**
 * The Projection chart tooltip's assumptions by year: the return, inflation and the year's raise
 * (the salary raise while working, a raise strategy's spending raise in retirement).
 */
import { strategyAnchorRate } from "@/lib/pure/retirement/gk-anchor-rate";
import { annualRaiseLabel } from "@/lib/pure/household/raise-rates";
import { runningStrategyConfig } from "@/lib/config/stored-withdrawal-strategy";
import { spendingRaiseText } from "@/lib/config/display-labels";
import {
  clampInflationRate,
  clampPostRetirementRaise,
} from "@/lib/pure/simulation/inflation-rate";
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { MonteCarloPercentileBand } from "@/lib/pure/simulation/monte-carlo.types";

type RateText = string | null | undefined;

/** One year's tooltip fields, built from the plan's settings once. */
export function yearAssumptionFields(
  settings: {
    annualInflation: string;
    postRetirementInflation?: RateText;
    salaryAnnualIncrease?: RateText;
    withdrawalStrategy: string;
  },
  perPersonSettings: Parameters<typeof annualRaiseLabel>[1],
  years: EngineYearProjection[],
) {
  // The rates as the engine runs them.
  const inflation = clampInflationRate(Number(settings.annualInflation));
  const gkAnchor = strategyAnchorRate(settings.withdrawalStrategy, years);
  const rateOf = (v: RateText) => (v == null ? null : Number(v));
  const salaryRaise = annualRaiseLabel(
    rateOf(settings.salaryAnnualIncrease),
    perPersonSettings,
  );
  const usesRaise =
    runningStrategyConfig(settings.withdrawalStrategy).spendingRule
      .laterYears === "raise";
  const storedRaise = rateOf(settings.postRetirementInflation);
  const raise =
    storedRaise === null ? null : clampPostRetirementRaise(storedRaise);

  return (
    yearRow: EngineYearProjection,
    band: MonteCarloPercentileBand | undefined,
  ) => {
    const datum: Record<string, number | string> = {};
    datum._planReturn = yearRow.annualizedReturnRate;
    datum._inflation = inflation;
    if (band?.assumptions) {
      datum._simReturn = band.assumptions.expectedReturn;
      datum._simVolatility = band.assumptions.volatility;
      if (band.assumptions.inflation) {
        const { stdDev, priceLevel } = band.assumptions.inflation;
        datum._simInflationSd = stdDev;
        datum._pricesP25 = priceLevel.p25;
        datum._pricesP50 = priceLevel.p50;
        datum._pricesP75 = priceLevel.p75;
      }
    }
    if (yearRow.phase === "accumulation") datum._salaryRaise = salaryRaise;
    else if (usesRaise)
      datum._spendingRaise = spendingRaiseText(
        raise,
        band?.assumptions?.inflation?.stdDev,
      );
    if (yearRow.phase === "decumulation" && gkAnchor !== null) {
      datum._gkAnchor = gkAnchor;
      const range = band?.assumptions?.gkAnchorRange;
      if (range) {
        datum._gkAnchorP25 = range.p25;
        datum._gkAnchorP75 = range.p75;
      }
    }
    return datum;
  };
}
