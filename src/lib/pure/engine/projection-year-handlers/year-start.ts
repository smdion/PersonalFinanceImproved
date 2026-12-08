/** A decumulation year's start: a split year's work months' saving, credited before any step
 *  reads the year's balances, and what its need reads of the start (`YearStart`). */
import type { DecumulationSlot } from "../types/routing";
import { yearWorkPay, type WorkMonthsSaving, type WorkPay } from "./work-pay";
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import { scopedBalances } from "../balance-utils";
import { resolveAccumulationConfig } from "../override-resolution";
import { rowLimitGrowth } from "../contribution-projection";
import type { IrmaaCharge } from "./irmaa-charge";
import { routeYearContributions } from "./year-contributions";
import type { WorkPartCaps } from "./decumulation-spec-contributions";
import {
  distributeYearContributions,
  yearContributionTotals,
} from "./contribution-credits";
import { settle } from "./settle";
import type { rmdIncomeByOwner } from "./decumulation-income";
import { withPortfolioRmd, type BesideDrawPricing } from "./portfolio-rmd";
import type {
  DecumulationSetup,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** What the year's start settles, which its need reads. */
export type YearStart = {
  irmaa: IrmaaCharge | undefined;
  saving: WorkMonthsSaving;
  /** Each RMD's Traditional draw by category, routed first, and its pins (`yearRmdFloor`). */
  rmdFloor: DecumulationSlot[];
  rmdPins: ReadonlyMap<string, number> | undefined;
};

/** The work months' credits (UD-02), before any step reads the year's balances: a split year's
 *  setup is then re-scoped to the balances after them (its Portfolio exclusion, the retirement
 *  and total balances), so Portfolio money they put in is never drawn for spending. */
export function creditWorkMonths(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: DecumulationSetup,
): {
  setup: DecumulationSetup;
  saving: WorkMonthsSaving;
  workPart?: WorkPartCaps;
} {
  if (setup.workShare <= 0) return { setup, saving: { slots: [] } };
  const worked = workMonthsContributions(ctx, state, setup);
  return { setup: rescoped(ctx, state, setup), ...worked };
}

/** `setup` re-scoped to the balances as they stand: its Portfolio exclusion, the retirement and
 *  total balances. */
function rescoped(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: DecumulationSetup,
): DecumulationSetup {
  const nonRetirement = computeNonRetirementExclusion(
    ctx.indAccounts,
    state.indBalance,
    ctx.indKey,
  );
  const scoped = scopedBalances(state.balances, nonRetirement);
  const { allAccountsBalance: totalBalance, retirementBalance } = scoped;
  return { ...setup, nonRetirement, totalBalance, retirementBalance };
}

/** The year's income beside its draw, at its start: the work months' pay (`yearWorkPay`), then
 *  each owner's Portfolio-parented RMD share (`withPortfolioRmd`); the setup is re-scoped to
 *  the balances after it. */
export function yearIncomeBesideDraw(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  start: BesideDrawPricing & {
    setup: DecumulationSetup;
    saving: WorkMonthsSaving;
  },
  rmd: {
    owed: ReturnType<typeof rmdIncomeByOwner>;
    rmdFloor: DecumulationSlot[];
  },
): { setup: DecumulationSetup; pay: WorkPay } {
  const workPay = yearWorkPay(ctx, state, start, start.saving);
  const priced = { ...start, pay: workPay };
  const pay = withPortfolioRmd(ctx, state, priced, rmd);
  if (pay.portfolioRmd <= 0) return { setup: start.setup, pay };
  return { setup: rescoped(ctx, state, start.setup), pay };
}

/** A retirement year's work months (UD-02, `workShare`) save as a working year does, at their
 *  share: target, match, IRS limits, slots and credits, nothing else (no lump sums, ramp, gap draw,
 *  growth or IRMAA record); what they held of the year's caps goes to the retired months. */
function workMonthsContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: DecumulationSetup,
): { saving: WorkMonthsSaving; workPart: WorkPartCaps } {
  const { year, age } = setup;
  const { input } = ctx;
  const yearIndex = year - input.asOfDate.getFullYear();
  const config = resolveAccumulationConfig(
    year,
    state.accumulationDefaults,
    ctx.sortedAccOverrides,
  );
  const lgf = rowLimitGrowth(input, year);
  const specs = setup.yearSpecs ?? state.contributionSpecs;
  const terms = { yearIndex, config, lgf, specs };
  const sized = routeYearContributions(ctx, state, setup, terms);
  const { slots, specOverflow, cappedAmounts, specCuts, proRate } = sized;
  const { held, capRun } = sized.capsHeld;
  const workPart = { specs: specs ?? [], held, capRun };
  const totals = yearContributionTotals(
    slots,
    false,
    specs,
    specOverflow,
    state,
    setup.effectiveSalary,
    input.currentSalary,
    ctx.TAX_ADVANTAGED,
    year,
    age,
  );
  // The brokerage ramp is 0: a retirement year's ramp is reported, never credited.
  const credits = distributeYearContributions(
    specs,
    cappedAmounts,
    ctx.indAccounts,
    ctx.indKey,
    state.indBalance,
    state.brokBasis,
    slots,
    ctx.indParentCat,
    state.specToAccount,
    state.accountsWithSpecs,
    specCuts,
    proRate,
    false,
    totals.overflow,
    0,
    state.activeEmployerMatchByParentCat,
    state.indBasis,
  );
  settle(ctx, state, "decumulation.workMonthsContributions");
  return { saving: { slots, credits }, workPart };
}
