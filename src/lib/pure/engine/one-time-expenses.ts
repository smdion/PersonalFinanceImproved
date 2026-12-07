/** One-time expenses: after-tax money a working year pays once from retirement money, drawn
 *  beside its gap-year spending need and RMDs (gap-year-draw.ts). A retirement year, or a year
 *  outside the projection, doesn't charge one: the run lists it as uncharged. */
import { roundToCents, safeDivide, sumBy } from "../../utils/math";
import type { EngineYearProjection, ProjectionInput } from "./types";
import type {
  OneTimeExpenseDraw,
  UnchargedOneTimeExpense,
} from "./types/year-overrides";

/** The year's one-time expenses, summed; $0 in a year with none. */
export function oneTimeExpenseOf(
  input: Pick<ProjectionInput, "oneTimeExpenses">,
  year: number,
): number {
  const due = (input.oneTimeExpenses ?? []).filter((e) => e.year === year);
  return roundToCents(sumBy(due, (e) => Math.max(0, e.amount)));
}

/**
 * The expense's part of the year's draw: its share of the after-tax need, applied to the
 * withdrawal the need asked for and its tax (an RMD's forced excess stays the year's). What the
 * draw delivers after tax pays the expense first; what it can't pay is the expense's unmet need.
 */
export function oneTimeExpenseDraw(
  expense: number,
  draw: {
    need: number;
    targetWithdrawal: number;
    withdrawal: number;
    taxCost: number;
    delivered: number;
  },
): OneTimeExpenseDraw {
  const drawn = Math.min(expense, draw.need);
  const share = safeDivide(drawn, draw.need, 0);
  const asked = Math.min(draw.withdrawal, draw.targetWithdrawal);
  const paid = Math.min(drawn, Math.max(0, draw.delivered));
  return {
    need: expense,
    withdrawal: roundToCents(asked * share),
    taxCost: roundToCents(draw.taxCost * share),
    unmetNeed: roundToCents(expense - paid),
  };
}

/** The one-time expenses no year charged, each with its reason: its year is a retirement year,
 *  or outside the projection. */
export function unchargedOneTimeExpenses(
  input: Pick<ProjectionInput, "oneTimeExpenses">,
  years: readonly EngineYearProjection[],
): UnchargedOneTimeExpense[] {
  const charged = new Set(
    years.filter((y) => y.oneTimeExpense).map((y) => y.year),
  );
  return (input.oneTimeExpenses ?? [])
    .filter((e) => e.amount > 0 && !charged.has(e.year))
    .map((e) => ({
      ...e,
      reason: years.some((y) => y.year === e.year)
        ? "retirementYear"
        : "outsideProjection",
    }));
}
