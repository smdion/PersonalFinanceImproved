/** A decumulation year's start: a split year's work months' saving, credited before any step
 *  reads the year's balances, and what its need reads of the start (`YearStart`). */
import type { AccumulationSlot, DecumulationSlot } from "../types/routing";
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import { scopedBalances } from "../balance-utils";
import { resolveAccumulationConfig } from "../override-resolution";
import type { IrmaaCharge } from "./irmaa-charge";
import { routeYearContributions } from "./year-contributions";
import {
  distributeYearContributions,
  yearContributionTotals,
} from "./contribution-credits";
import { settle } from "./settle";
import type {
  DecumulationSetup,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** What the work months save: their slots (whose pre-tax money the wages leave out) and the
 *  employee's and employer's totals; absent totals with none. */
export type WorkMonthsSaving = {
  slots: AccumulationSlot[];
  totals?: { employee: number; employer: number };
};

/** What the year's start settles, which its need reads. */
export type YearStart = {
  irmaa: IrmaaCharge | undefined;
  saving: WorkMonthsSaving;
  /** Each RMD's Traditional draw by category, routed first (`yearRmdFloor`). */
  rmdFloor: DecumulationSlot[];
};

/** The work months' credits (UD-02), before any step reads the year's balances: a split year's
 *  setup is then re-scoped to the balances after them (its Portfolio exclusion, the retirement
 *  and total balances), so Portfolio money they put in is never drawn for spending. */
export function creditWorkMonths(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: DecumulationSetup,
): { setup: DecumulationSetup; saving: WorkMonthsSaving } {
  const saving = workMonthsContributions(ctx, state, setup);
  if (setup.workShare <= 0) return { setup, saving };
  const nonRetirement = computeNonRetirementExclusion(
    ctx.indAccounts,
    state.indBalance,
    ctx.indKey,
  );
  const scoped = scopedBalances(state.balances, nonRetirement);
  const { allAccountsBalance: totalBalance, retirementBalance } = scoped;
  const rescoped = { nonRetirement, totalBalance, retirementBalance };
  return { setup: { ...setup, ...rescoped }, saving };
}

/** A retirement year's work months (UD-02, `workShare`) save as a working year does, at their
 *  share: the target and match, the IRS limits, the slots and their credits, and nothing else a
 *  working year runs (no lump sums, ramp, gap draw, growth or IRMAA record of its own). */
function workMonthsContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  setup: DecumulationSetup,
): WorkMonthsSaving {
  const { year, age } = setup;
  if (setup.workShare <= 0) return { slots: [] };
  const { input } = ctx;
  const yearIndex = year - input.asOfDate.getFullYear();
  const config = resolveAccumulationConfig(
    year,
    state.accumulationDefaults,
    ctx.sortedAccOverrides,
  );
  const lgf = Math.pow(1 + input.limitGrowthRate, yearIndex);
  const specs = setup.yearSpecs ?? state.contributionSpecs;
  const terms = { yearIndex, config, lgf, specs };
  const sized = routeYearContributions(ctx, state, setup, terms);
  const { slots, specOverflow, cappedAmounts, specCuts, proRate } = sized;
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
  distributeYearContributions(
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
  const { totalEmployee: employee, totalEmployer: employer } = totals;
  return employee + employer > 0
    ? { slots, totals: { employee, employer } }
    : { slots };
}
