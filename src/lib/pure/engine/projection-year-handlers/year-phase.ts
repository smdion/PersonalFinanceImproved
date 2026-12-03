/** A projected year's phase: a working year, or a retirement year with its Portfolio-parented balances. */
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import { payAtWork } from "./at-work";
import {
  projectSalary,
  startingSalary,
  withYearZeroBonus,
} from "./year-salary";
import type {
  ProjectionContext,
  ProjectionLoopState,
  YearPhase,
} from "./types";

type PhaseContext = Pick<
  ProjectionContext,
  | "input"
  | "firstYearFraction"
  | "hasPerPersonSalary"
  | "salaryGrowthRate"
  | "salaryOverrideMap"
  | "perPersonSalaryOverrides"
  | "currentYearBonusAdjustment"
  | "workingYearsByPerson"
>;

/** Whether anyone is paid in year 0: its pay as a working year 0 would have it (`projectSalary`,
 *  `withYearZeroBonus`), with the people away taken out (`payAtWork`), is above $0. */
function paidInYearZero(ctx: PhaseContext): boolean {
  const year = ctx.input.asOfDate.getFullYear();
  const pay = withYearZeroBonus(
    ctx,
    projectSalary(ctx, startingSalary(ctx), year, 0),
  );
  return payAtWork(ctx, year, pay.salary, pay.byPerson).salary > 0;
}

/** Whether this year runs as a working year: every year before the retirement year, and a
 *  retirement year 0 with months left and someone paid in it (UD-02, a pro-rated working
 *  year). Any other retirement year runs as one, year 0 with nobody paid included. */
export function isWorkingYear(
  ctx: PhaseContext,
  year: number,
  yearIndex: number,
): boolean {
  if (year !== ctx.input.retirementYear) return year < ctx.input.retirementYear;
  return yearIndex === 0 && ctx.firstYearFraction < 1 && paidInYearZero(ctx);
}

/** This year's phase (`isWorkingYear`). A retirement year carries its Portfolio-parented balances. */
export function yearPhase(
  year: number,
  yearIndex: number,
  ctx: PhaseContext & Pick<ProjectionContext, "indAccounts" | "indKey">,
  partBalances: ProjectionLoopState["indBalance"],
): YearPhase {
  if (isWorkingYear(ctx, year, yearIndex))
    return { isAccumulation: true, nonRetirement: undefined };
  return {
    isAccumulation: false,
    nonRetirement: computeNonRetirementExclusion(
      ctx.indAccounts,
      partBalances,
      ctx.indKey,
    ),
  };
}
