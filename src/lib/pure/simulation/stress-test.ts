/**
 * Stress test parameter sets: canonical "conservative" and "optimistic" assumptions any UI can run
 * the projection with, side by side. The conservative values are tail risk (roughly the bottom
 * decile of 30-year US returns after taxes and fees, high inflation, no real salary growth).
 */

import { formatPercent } from "@/lib/utils/format";
import { ROSY_REAL_RETURN_ABOVE } from "@/lib/config/rosy-assumptions";
import { clampInflationRate } from "@/lib/pure/simulation/inflation-rate";
import {
  DEFAULT_RETURN_RATE,
  DEFAULT_INFLATION_RATE,
  DEFAULT_WITHDRAWAL_RATE,
} from "@/lib/constants";

interface StressTestParams {
  /** Nominal annual return rate (e.g. 0.05 = 5%). */
  returnRate: number;
  /** Annual inflation rate (e.g. 0.04 = 4%). */
  inflationRate: number;
  /** Annual real salary growth rate (e.g. 0.0 = 0% real growth). */
  salaryGrowthRate: number;
  /** Withdrawal-rate cushion (e.g. 0.035 = 3.5% safe withdrawal). */
  withdrawalRate: number;
  /** Human-readable label for the UI. */
  label: string;
  /** One-line description of the scenario for the UI tooltip. */
  description: string;
}

/**
 * Conservative tail-risk scenario: roughly the bottom decile of historical US 30-year equity
 * outcomes plus elevated inflation.
 */
export const STRESS_TEST_CONSERVATIVE: StressTestParams = {
  returnRate: 0.05, // 5% nominal — matches Trinity Study tail
  inflationRate: 0.04, // 4% — early-1980s elevated inflation
  salaryGrowthRate: 0.0, // 0% real — no career upside
  withdrawalRate: 0.035, // 3.5% — safer than the 4% rule
  label: "Conservative stress test",
  description:
    "Bottom-decile 30-year returns, elevated inflation, no real salary growth, " +
    "3.5% withdrawal. Asks: what if I get unlucky?",
};

/**
 * Optimistic scenario for the upper bound of the stress test. Matches
 * roughly the top quartile of historical US 30-year equity returns with
 * benign inflation and steady salary growth.
 */
export const STRESS_TEST_OPTIMISTIC: StressTestParams = {
  returnRate: 0.09, // 9% nominal — top quartile
  inflationRate: 0.02, // 2% — Fed target
  salaryGrowthRate: 0.02, // 2% real — career growth
  withdrawalRate: 0.04, // 4% rule
  label: "Optimistic baseline",
  description:
    "Top-quartile 30-year returns, benign 2% inflation, 2% real salary growth, " +
    "4% withdrawal. Asks: what if the next 30 years look like the best stretches?",
};

/**
 * The default-good scenario most users start from. Uses long-run averages.
 */
export const STRESS_TEST_BASELINE: StressTestParams = {
  returnRate: DEFAULT_RETURN_RATE, // 7% nominal — a stock-and-bond mix (US stocks alone ~10%)
  inflationRate: DEFAULT_INFLATION_RATE, // 3% — long-run US average
  salaryGrowthRate: 0.01, // 1% real
  withdrawalRate: DEFAULT_WITHDRAWAL_RATE,
  label: "Long-run baseline",
  description:
    "Long-run averages for a stock-and-bond mix: 7% nominal return, 3% " +
    "inflation, 1% real salary growth, 4% withdrawal. The default unless you " +
    "change it.",
};

/**
 * Convenience: get all three scenarios in display order
 * (conservative → baseline → optimistic). UI can map over this for the
 * side-by-side stress test view.
 */
export function getStressTestScenarios(): StressTestParams[] {
  return [
    STRESS_TEST_CONSERVATIVE,
    STRESS_TEST_BASELINE,
    STRESS_TEST_OPTIMISTIC,
  ];
}

/** One band of the plan's return table: its nominal yearly return from this age on. */
interface ReturnBand {
  age: number;
  rate: number;
}

/**
 * Flags "rosy" assumptions against historical norms so the UI can nudge toward the conservative
 * stress test. The return is judged after the plan's inflation, so its `userValue` and
 * `threshold` are real rates; inflation below 2.5% and salary growth above 4% are nominal.
 */
export interface RosyAssumptionFlag {
  field: "returnRate" | "inflationRate" | "salaryGrowthRate";
  userValue: number;
  threshold: number;
  message: string;
}

/** The lowest and highest nominal returns of the return table; null when it has no band. */
export function returnTableRange(
  returnRates: readonly ReturnBand[],
): { low: number; high: number } | null {
  if (returnRates.length === 0) return null;
  const rates = returnRates.map((band) => band.rate);
  return { low: Math.min(...rates), high: Math.max(...rates) };
}

/** The return-table band with the highest return after inflation, when it is above the line. */
function rosyReturn(
  returnRates: readonly ReturnBand[],
  inflation: number,
): RosyAssumptionFlag | null {
  const top = returnRates.reduce<ReturnBand | null>(
    (best, band) => (best === null || band.rate > best.rate ? band : best),
    null,
  );
  if (top === null) return null;
  const real = (1 + top.rate) / (1 + inflation) - 1;
  if (real <= ROSY_REAL_RETURN_ABOVE) return null;
  const line = formatPercent(ROSY_REAL_RETURN_ABOVE, 1);
  return {
    field: "returnRate",
    userValue: real,
    threshold: ROSY_REAL_RETURN_ABOVE,
    message:
      `Your return table assumes ${formatPercent(top.rate, 1)} a year in ` +
      `its band from age ${top.age}, about ${formatPercent(real, 1)} after ` +
      `the plan's ${formatPercent(inflation, 1)} inflation: above ${line}. ` +
      `Since 1928, US stocks have returned about 7% a year after inflation, ` +
      `and a mix with bonds less. More than ${line} after inflation, held ` +
      `for years, assumes a portfolio that is mostly stocks. Run the ` +
      `Conservative Stress Test to see how the projection holds up if ` +
      `returns are lower.`,
  };
}

export function detectRosyAssumptions(
  returnRates: readonly ReturnBand[],
  inflationRate: number,
  salaryGrowthRate: number,
): RosyAssumptionFlag[] {
  const flags: RosyAssumptionFlag[] = [];

  const returnFlag = rosyReturn(returnRates, clampInflationRate(inflationRate));
  if (returnFlag) flags.push(returnFlag);

  if (inflationRate < 0.025) {
    flags.push({
      field: "inflationRate",
      userValue: inflationRate,
      threshold: 0.025,
      message:
        `Your inflation assumption (${formatPercent(inflationRate, 1)}) is ` +
        `below the long-run US historical average (~3%). The 1970s saw ` +
        `9–14%; 2021–2023 saw 6–9%. Consider running the stress test at ` +
        `4% inflation to see the downside.`,
    });
  }

  if (salaryGrowthRate > 0.04) {
    flags.push({
      field: "salaryGrowthRate",
      userValue: salaryGrowthRate,
      threshold: 0.04,
      message:
        `Your assumed salary growth rate (${formatPercent(salaryGrowthRate, 1)}) ` +
        `is above 4% per year. Career growth slows after early career and ` +
        `can stall during recessions. Consider running the stress test at ` +
        `0% real growth.`,
    });
  }

  return flags;
}
