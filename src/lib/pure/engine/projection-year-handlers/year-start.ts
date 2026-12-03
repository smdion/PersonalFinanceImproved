/** A decumulation year's start: a split year's work months' saving, credited before any step
 *  reads the year's balances, and what its need reads of the start (`YearStart`). */
import type { DecumulationSlot } from "../types/routing";
import { yearWorkPay, type WorkMonthsSaving, type WorkPay } from "./work-pay";
import { computeNonRetirementExclusion } from "@/lib/pure/accounts/eligibility";
import { scopedBalances } from "../balance-utils";
import { resolveAccumulationConfig } from "../override-resolution";
import type { IrmaaCharge } from "./irmaa-charge";
import { routeYearContributions } from "./year-contributions";
import {
  distributeYearContributions,
  yearContributionTotals,
} from "./contribution-credits";
import { refreshViews, settle } from "./settle";
import { roundToCents, sumBy } from "../../../utils/math";
import { isPreTaxType, isRetirementMoney } from "../../../config/account-types";
import { rampBrokerages } from "../../accounts/brokerage-ramp";
import { followInflows } from "../brokerage-basis";
import { stackedDrawCost, type IncomeBeside } from "../draw-cost";
import { computeTaxFromSlots } from "../tax-estimation";
import { debitByBalance } from "../individual-accounts/debit-by-balance";
import { creditByWeight } from "../individual-accounts/part-weights";
import { rmdOwnerOf } from "../rmd-enforcement";
import type { rmdIncomeByOwner } from "./decumulation-income";
import { portfolioRmdShare } from "./year-rmd-qcd";
import type {
  DecumulationSetup,
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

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
  return { setup: rescoped(ctx, state, setup), saving };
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

/** What the year's income beside its draw is priced on. */
type BesideDrawPricing = Pick<
  DecumulationYear,
  "taxRates" | "tables" | "ssIncome"
>;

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

/** `priced.pay` with each owner's Portfolio-parented Traditional parts' share of their RMD
 *  (`portfolioRmdShare`) taken by balance, its tax (`portfolioRmdTax`) in `taxAlone`, and the
 *  rest credited to Portfolio brokerages. */
function withPortfolioRmd<Pay extends IncomeBeside>(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  priced: BesideDrawPricing & { pay: Pay },
  rmd: {
    owed: ReturnType<typeof rmdIncomeByOwner>;
    rmdFloor: DecumulationSlot[];
  },
): Pay {
  const parts = { balances: state.indBalance, keyOf: ctx.indKey };
  let taken = 0;
  for (const owner of rmd.owed.rmdByPerson ?? []) {
    const amount = portfolioRmdShare(ctx, state, owner);
    const portfolioTraditional = ctx.indAccounts.filter(
      (ia) =>
        rmdOwnerOf(ia, ctx.primaryPersonId) === owner.personId &&
        isPreTaxType(ia.taxType) &&
        !isRetirementMoney(ia.parentCategory),
    );
    debitByBalance(parts, portfolioTraditional, amount);
    taken = roundToCents(taken + amount);
  }
  if (taken <= 0) return priced.pay;
  const retirementRmd = sumBy(rmd.rmdFloor, (s) => s.traditionalWithdrawal);
  const tax = portfolioRmdTax(ctx, state, priced, taken, retirementRmd);
  const ledger = { ...ctx, ...state };
  const brokerages = rampBrokerages(ctx.indAccounts);
  followInflows(
    ctx.indAccounts,
    ctx.indKey,
    parts.balances,
    state.brokBasis,
    () => creditByWeight(ledger, brokerages, taken - tax, [parts.balances]),
  );
  refreshViews(ctx, state);
  const taxAlone = roundToCents(priced.pay.taxAlone + tax);
  return { ...priced.pay, portfolioRmd: taken, taxAlone };
}

/** The Portfolio RMD's tax: its dollar share of what the year's whole taxable RMD adds to the tax
 *  on the income beside the draw and Social Security (the benefits it makes taxable included). */
function portfolioRmdTax(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  start: BesideDrawPricing & { pay: IncomeBeside },
  portfolioRmd: number,
  retirementRmd: number,
): number {
  const { tables } = start;
  const { filingStatus } = ctx.input;
  const taxRates = {
    ...start.taxRates,
    taxBrackets: tables.grownTaxBrackets,
    standardDeduction: tables.grownStandardDeduction,
    ltcgBrackets: tables.grownLtcgBrackets,
  };
  const added = (rmd: number) =>
    stackedDrawCost({
      price: (besideDraw) =>
        computeTaxFromSlots({
          slots: [],
          totalTraditionalWithdrawal: rmd,
          taxableSS: besideDraw,
          balances: state.balances,
          taxRates,
          filingStatus,
          rothTaxableGrowth: 0,
          penaltyCost: 0,
        }),
      pay: start.pay,
      ssIncome: start.ssIncome,
      firstTaxableSS: 0,
      filingStatus,
      ssSurplus: 0,
    }).taxCost;
  const whole = portfolioRmd + retirementRmd;
  return roundToCents((added(whole) - added(0)) * (portfolioRmd / whole));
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
