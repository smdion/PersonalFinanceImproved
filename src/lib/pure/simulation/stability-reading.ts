/** A projection's spending-stability reading: the retirement years that spend, each draw, raise
 *  baseline, spending and budget a rate a year (UD-01). One rule for the Simulation (trial-run.ts)
 *  and the stability chart; each grows the year-1 baseline by its own inflation. */
import { spendingYears, yearlyDraw, yearlyRate } from "../engine";
import type { EngineYearProjection } from "../engine/types";
import { strategySpending } from "../retirement/strategy-spending";

export function stabilityReading(years: readonly EngineYearProjection[]) {
  return spendingYears(years).map((y) => ({
    row: y,
    /** What the year drew, as a rate a year (the strategy view's measure). */
    draw: yearlyDraw(y),
    /** The year's raise-adjusted target (the baseline of a strategy that raises). */
    raiseBaseline: yearlyRate(y.targetWithdrawal, y.proRateFraction),
    /** What the strategy had the household spend, and the year's budget (the budget view). */
    spending: yearlyRate(strategySpending(y), y.proRateFraction),
    budget: yearlyRate(y.budgetOnlyExpenses, y.proRateFraction),
  }));
}
