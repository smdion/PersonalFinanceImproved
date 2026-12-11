/**
 * The Projection chart tooltip's assumptions by year: the plan's return and inflation, the year's
 * raise (the salary raise while working, a raise strategy's spending raise in retirement), and
 * what the Simulation's trials drew that year (median and middle half).
 */
import { strategyAnchorRate } from "@/lib/pure/retirement/gk-anchor-rate";
import { annualRaiseLabel } from "@/lib/pure/household/raise-rates";
import { runningStrategyConfig } from "@/lib/config/stored-withdrawal-strategy";
import {
  anchorRateText,
  likelyRateText,
  priceLevelText,
  RAISE_WORDS,
  spendingRaiseText,
  TOOLTIP_ASSUMPTION_LABELS as LABELS,
} from "@/lib/config/display-labels";
import { formatPercent } from "@/lib/utils/format";
import {
  clampInflationRate,
  clampPostRetirementRaise,
} from "@/lib/pure/simulation/inflation-rate";
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { MonteCarloPercentileBand } from "@/lib/pure/simulation/monte-carlo.types";

type RateText = string | null | undefined;

/** One tooltip row: its label and its value as shown. */
export type AssumptionRow = readonly [label: string, text: string];

/** One year's tooltip rows, built from the plan's settings once. */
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
  ): AssumptionRow[] => {
    const drawn = band?.assumptions;
    const drawnInflation = drawn?.inflation;
    const retired = yearRow.phase === "decumulation";
    const rows: (AssumptionRow | false | undefined)[] = [
      [LABELS.planReturn, formatPercent(yearRow.annualizedReturnRate, 1)],
      drawn && [LABELS.simulationReturn, likelyRateText(drawn.drawnReturn)],
      [LABELS.inflation, formatPercent(inflation, 1)],
      drawnInflation && [
        LABELS.simulationInflation,
        likelyRateText(drawnInflation.rate),
      ],
      !retired && [RAISE_WORDS.salary, salaryRaise],
      retired && usesRaise && [RAISE_WORDS.spending, spendingRaiseText(raise)],
      retired &&
        usesRaise &&
        raise !== null &&
        drawnInflation?.raise && [
          LABELS.simulationRaise,
          likelyRateText(drawnInflation.raise),
        ],
      drawnInflation &&
        drawnInflation.priceLevel.p75 > 1 && [
          LABELS.prices,
          priceLevelText(drawnInflation.priceLevel),
        ],
      retired &&
        gkAnchor !== null && [
          LABELS.anchor,
          anchorRateText(gkAnchor, drawn?.gkAnchorRange),
        ],
    ];
    return rows.filter((row) => row !== false && row !== undefined);
  };
}
