/** A projection's spending-stability reading: the retirement years that spend, each draw, raise
 *  baseline, spending and budget a rate a year (UD-01). One rule for the Simulation (trial-run.ts)
 *  and the stability chart; each grows the anchor year's draw by its own inflation. */
import {
  shortfallFloor,
  spendingYears,
  yearlyDraw,
  yearlyRate,
} from "../engine";
import type { EngineYearProjection, ProjectionInput } from "../engine/types";
import { strategySpending } from "../retirement/strategy-spending";
import { safeDivide } from "../../utils/math";

/** What the Simulation reads of a run's phases (the engine's, the same in every trial): its
 *  spending years, its first retirement year's index (none: past its end) and the index of the
 *  year its sustainable withdrawal reads (the first that spends, else the retirement year). */
export function runPhases(
  years: readonly EngineYearProjection[],
  input: Pick<ProjectionInput, "retirementYear" | "asOfDate">,
) {
  const spending = spendingYears(years);
  const retired = years.findIndex((y) => y.phase === "decumulation");
  const readYear = spending[0]?.year ?? input.retirementYear;
  return {
    spending,
    firstRetiredIndex: retired < 0 ? years.length : retired,
    sustainableIndex: readYear - input.asOfDate.getFullYear(),
  };
}

/** A year's stability ratio: what it drew or spent over its baseline. A year whose need went
 *  materially unmet reads 0, as the plan judge fails it, whatever its baseline; a year with no
 *  baseline otherwise reads 1: it asked nothing, and got it. */
export function yearRatio(
  measured: number,
  baseline: number,
  unmetNeed: boolean,
) {
  return unmetNeed ? 0 : safeDivide(measured, baseline, 1);
}

type StabilityReading = ReturnType<typeof stabilityReading>[number];

/** Where a strategy without raises is measured from: the first spending year that draws over
 *  its shortfall floor. An earlier year Social Security covers would anchor every baseline at 0.
 *  -1: no year draws. */
function stabilityAnchor(readings: readonly StabilityReading[]) {
  return readings.findIndex((r) => r.draw >= shortfallFloor(r.spending));
}

/** Each spending year's "vs strategy" baseline: a raise strategy's raise baseline; otherwise
 *  the anchor year's draw grown by `growth(anchorYear, year)` (inflation between two calendar
 *  years), and 0 before the anchor. */
export function strategyBaselines(
  readings: readonly StabilityReading[],
  usesRaise: boolean,
  growth: (fromYear: number, toYear: number) => number,
) {
  if (usesRaise) return readings.map((r) => r.raiseBaseline);
  const anchor = readings[stabilityAnchor(readings)];
  return readings.map((r) =>
    !anchor || r.row.year < anchor.row.year
      ? 0
      : anchor.draw * growth(anchor.row.year, r.row.year),
  );
}

export function stabilityReading(years: readonly EngineYearProjection[]) {
  return spendingYears(years).map((y) => ({
    row: y,
    /** What the year drew, as a rate a year (the strategy view's measure). */
    draw: yearlyDraw(y),
    /** The year's raise-adjusted need, not capped at the balance (the baseline of a strategy
     *  that raises). */
    raiseBaseline: yearlyRate(y.grossedUpNeed, y.proRateFraction),
    /** What the strategy had the household spend, and the year's budget (the budget view). */
    spending: yearlyRate(strategySpending(y), y.proRateFraction),
    budget: yearlyRate(y.budgetOnlyExpenses, y.proRateFraction),
  }));
}
