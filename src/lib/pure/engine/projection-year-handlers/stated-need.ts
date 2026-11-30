/**
 * The household's stated need for the first decumulation year, in that
 * year's dollars, before any spending strategy adjusts it: what Coast FIRE
 * tests the first year's actual spending against.
 */
import { roundToCents } from "../../../utils/math";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** The share of its year a plan year spends (UD-01): a retirement year 0 its
 *  months left, every other year all of it. */
export const yearSpendingShare = (
  isAccumulation: boolean,
  yearIndex: number,
  ctx: ProjectionContext,
) => (!isAccumulation && yearIndex === 0 ? ctx.firstYearFraction : 1);

/** The stated need, once the first decumulation year's budget is set: the budget the loop
 *  seeded, after this year's override and any loan ending; rate-seeded (no budget seed), the
 *  inflated budget. A retirement year 0 states its share, as it spends its share (UD-01). */
export function recordStatedNeed(
  state: ProjectionLoopState,
  ctx: ProjectionContext,
  yearIndex: number,
): void {
  const { input, inflation } = ctx;
  state.firstDecumulationYearStatedNeed = roundToCents(
    (input.rateSeededDecumulationYear1 === true
      ? input.decumulationAnnualExpenses * inflation.growth(yearIndex)
      : state.budgetOnlyExpenses) * yearSpendingShare(false, yearIndex, ctx),
  );
}
