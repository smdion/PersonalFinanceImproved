/** A working year's flows, in order: contributions, the gap draw, growth, goal draws. */
import type { resolveAccumulationConfig } from "../override-resolution";
import type {
  PreYearSetup,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";
import { brokerageGoalDraws, yearGapDraw } from "./goal-draws";
import type { sizeYearContributions } from "./year-contributions";
import {
  creditYearLumpSums,
  distributeYearContributions,
} from "./contribution-credits";
import {
  fullYearWages,
  workedYearWages,
  workingYearIncome,
} from "./working-year-wages";
import { salaryByPersonOf } from "./salary-by-person";
import { recordTaxYear, wholeTaxYear } from "./whole-tax-year";
import { settle } from "./settle";
import { growYear } from "./year-growth";
import { shareOfYearReturn } from "./stated-need";

/** The year's contributions credited and spread to each account, the gap
 *  year's draw, the year's growth and the brokerage withdrawals and goals. */
export function runWorkingYearFlows(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: PreYearSetup,
  terms: {
    yearIndex: number;
    config: ReturnType<typeof resolveAccumulationConfig>;
    sized: ReturnType<typeof sizeYearContributions>;
  },
) {
  const { yearIndex, config, sized } = terms;
  const { year, returnRate, effectiveSalary: projectedSalary } = setup;
  const {
    indAccounts: individualAccounts,
    indKey: individualKey,
    indParentCat: individualParentCategory,
    firstYearFraction,
  } = ctx;
  const {
    activeEmployerMatchByParentCat: activeEmployerMatchByParentCategory,
    indBalance: individualBalance,
    indBasis: individualBasis,
    brokBasis: brokerageBasis,
    specToAccount,
    accountsWithSpecs,
  } = state;
  const { slots, rampAmount, proRate, lateYearCut } = sized;
  const { overflow, contributionSpecs, gapNeed, routeWarnings } = sized;

  creditYearLumpSums(config, ctx, state);
  const {
    indContributions: individualContributions,
    indMatch: individualMatch,
    indIntentional: individualIntentional,
    indOverflow: individualOverflow,
    indRamp: individualRamp,
  } = distributeYearContributions(
    contributionSpecs,
    sized.cappedAmounts,
    individualAccounts,
    individualKey,
    individualBalance,
    brokerageBasis,
    slots,
    individualParentCategory,
    specToAccount,
    accountsWithSpecs,
    sized.specCuts,
    proRate,
    sized.useRealContributions,
    overflow,
    rampAmount,
    activeEmployerMatchByParentCategory,
    individualBasis,
  );
  settle(ctx, state, "accumulation.contributions");
  const { gapRun, gapDraw } = yearGapDraw(ctx, state, gapNeed, routeWarnings);
  settle(ctx, state, "accumulation.gapDraw");
  const wages = workedYearWages(
    ctx.input,
    fullYearWages(projectedSalary, slots, proRate, lateYearCut),
    proRate,
    salaryByPersonOf(ctx, projectedSalary, setup.effectiveSalaryByPerson),
  );
  const income = wholeTaxYear(
    workingYearIncome(wages, gapRun?.income),
    // The year's RMD money stays whole.
    {
      share: proRate,
      ...(gapRun?.rmdMoney ?? { rmdAdded: 0, portfolioRmd: 0 }),
    },
    ctx.input.filingStatus,
  );
  if (income) recordTaxYear(state, year, income);

  // The year's growth, pro-rated in year 0 (UD-01).
  const effectiveReturn =
    yearIndex === 0
      ? shareOfYearReturn(returnRate, firstYearFraction)
      : returnRate;
  const individualGrowth = growYear(ctx, state, effectiveReturn, false);
  settle(ctx, state, "accumulation.growth");

  const { goalWithdrawals, brokerageWithdrawals } = brokerageGoalDraws(
    ctx,
    state,
    year,
    routeWarnings,
  );
  settle(ctx, state, "accumulation.goalDraws");
  // Nothing writes between the goal draws and the year's close, which reads
  // the rows.
  settle(ctx, state, "accumulation.beforeReconcile");
  return {
    individualContributions,
    individualMatch,
    individualIntentional,
    individualOverflow,
    individualRamp,
    individualGrowth,
    gapRun,
    gapDraw,
    effectiveReturn,
    goalWithdrawals,
    brokerageWithdrawals,
  };
}
