/**
 * The household's stated need for the first decumulation year, in that
 * year's dollars, before any spending strategy adjusts it: what Coast FIRE
 * tests the first year's actual spending against.
 */
import { roundToCents } from "../../../utils/math";
import { MONTHS_PER_YEAR } from "../../../constants";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** The share of its year a retirement year has in the plan (UD-01), what it grows for: year 0 its
 *  months left, every other year all of it. */
export const yearPlanShare = (
  isAccumulation: boolean,
  yearIndex: number,
  ctx: Pick<ProjectionContext, "firstYearFraction">,
) => (!isAccumulation && yearIndex === 0 ? ctx.firstYearFraction : 1);

/** Each earner's work months (personId → months) in the plan's `retirementYear`, year 0's inside
 *  its months left (UD-02): `retirementYearWorkMonths`; absent in any other year. */
const splitYearWorkMonths = (
  isAccumulation: boolean,
  yearIndex: number,
  { input }: Pick<ProjectionContext, "input">,
) =>
  !isAccumulation &&
  input.asOfDate.getFullYear() + yearIndex === input.retirementYear
    ? input.retirementYearWorkMonths
    : undefined;

/** The share of its year a plan year spends, its retired months in the plan (growth reads
 *  `yearPlanShare`): a retirement year's months in the plan (year 0's months left, UD-01) after
 *  the last earner's work months (UD-02); every other year all of it. */
export const yearSpendingShare = (
  isAccumulation: boolean,
  yearIndex: number,
  ctx: Pick<ProjectionContext, "firstYearFraction" | "input">,
) => {
  const planShare = yearPlanShare(isAccumulation, yearIndex, ctx);
  const work = splitYearWorkMonths(isAccumulation, yearIndex, ctx);
  if (work === undefined) return planShare;
  const planMonths = Math.round(planShare * MONTHS_PER_YEAR);
  const worked = Math.max(0, ...Object.values(work));
  return (planMonths - worked) / MONTHS_PER_YEAR;
};

/** A year's shares, as pre-year setup records them: `spendingShare`, `planShare`, `workShare`, a
 *  retirement year's work months, its months in the plan not retired (UD-02), 0 in any other year
 *  (its contribution share, contributionPart, reads it), and each earner's `workMonths` (pay). */
export const yearShares = (
  isAccumulation: boolean,
  yearIndex: number,
  ctx: Pick<ProjectionContext, "firstYearFraction" | "input">,
) => {
  const spendingShare = yearSpendingShare(isAccumulation, yearIndex, ctx);
  const planShare = yearPlanShare(isAccumulation, yearIndex, ctx);
  const workMonths = splitYearWorkMonths(isAccumulation, yearIndex, ctx);
  const workShare = planShare - spendingShare;
  return {
    spendingShare,
    planShare,
    workShare,
    ...(workMonths && { workMonths }),
  };
};

/** A year's return for its share of the year (UD-01): a retired year 0 grows only for its months
 *  left, (1 + rate)^share − 1; a whole year at its rate. Its share is `yearPlanShare`. */
export const shareOfYearReturn = (rate: number, share: number) =>
  share < 1 ? Math.pow(1 + rate, share) - 1 : rate;

/** The stated need, once, in the first retirement year that spends (firstSpendingYear's): the
 *  budget the loop seeded, after this year's override and any loan ending; rate-seeded (no budget
 *  seed), the inflated budget; times the year's share, as it spends its share (UD-01). */
export function recordStatedNeed(
  state: ProjectionLoopState,
  ctx: ProjectionContext,
  yearIndex: number,
): void {
  const share = yearSpendingShare(false, yearIndex, ctx);
  // Once, in the year firstSpendingYear names: the first retirement year with a share.
  if (state.firstDecumulationYearStatedNeed !== null || share === 0) return;
  const { input, inflation } = ctx;
  state.firstDecumulationYearStatedNeed = roundToCents(
    (input.rateSeededDecumulationYear1 === true
      ? input.decumulationAnnualExpenses * inflation.growth(yearIndex)
      : state.budgetOnlyExpenses) * share,
  );
}
