/** Each owner's Portfolio-parented Traditional parts pay their share of the owner's RMD, as
 *  income beside the year's draw: a retirement year's and a working year's alike. */
import type { DecumulationSlot } from "../types/routing";
import { roundToCents, sumBy } from "../../../utils/math";
import { rampBrokerages } from "../../accounts/brokerage-ramp";
import { followInflows } from "../brokerage-basis";
import { stackedDrawCost, type IncomeBeside } from "../draw-cost";
import { computeTaxFromSlots } from "../tax-estimation";
import { debitByBalance } from "../individual-accounts/debit-by-balance";
import { creditByWeight } from "../individual-accounts/part-weights";
import type { rmdIncomeByOwner } from "./decumulation-income";
import { ownerRmdParts } from "./helpers";
import { refreshViews } from "./settle";
import { isPortfolio, portfolioRmdShare } from "./year-rmd-qcd";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** What the year's income beside its draw is priced on. */
export type BesideDrawPricing = Pick<
  DecumulationYear,
  "taxRates" | "tables" | "ssIncome"
>;

/** `priced.pay` with each owner's Portfolio-parented Traditional parts' share of their RMD
 *  (`portfolioRmdShare`) taken by balance, its tax (`portfolioRmdTax`) in `taxAlone`, and the
 *  rest credited to Portfolio brokerages. */
export function withPortfolioRmd<Pay extends IncomeBeside>(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  priced: BesideDrawPricing & { pay: Pay },
  rmd: {
    owed: ReturnType<typeof rmdIncomeByOwner>;
    rmdFloor: DecumulationSlot[];
  },
): Pay {
  const { year } = rmd.owed;
  const parts = { balances: state.indBalance, keyOf: ctx.indKey };
  let taken = 0;
  for (const owner of rmd.owed.rmdByPerson ?? []) {
    const amount = portfolioRmdShare(ctx, state, owner, year);
    const owing = ownerRmdParts(ctx, owner.personId, year, isPortfolio);
    debitByBalance(parts, owing, amount);
    taken = roundToCents(taken + amount);
  }
  if (taken <= 0) return priced.pay;
  const retirementRmd = sumBy(rmd.rmdFloor, (s) => s.traditionalWithdrawal);
  const tax = portfolioRmdTax(ctx, state, priced, taken, retirementRmd);
  const paid = roundToCents(tax);
  const ledger = { ...ctx, ...state };
  const brokerages = rampBrokerages(ctx.indAccounts);
  followInflows(
    ctx.indAccounts,
    ctx.indKey,
    parts.balances,
    state.brokBasis,
    () => creditByWeight(ledger, brokerages, taken - paid, [parts.balances]),
  );
  refreshViews(ctx, state);
  const taxAlone = priced.pay.taxAlone + tax;
  return { ...priced.pay, portfolioRmd: taken, taxAlone };
}

/** The Portfolio RMD's tax, unrounded: its dollar share of what the year's whole taxable RMD adds
 *  to the tax on the income beside the draw and Social Security (the benefits it makes taxable
 *  included). */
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
    }).unroundedTaxCost;
  const whole = portfolioRmd + retirementRmd;
  return (added(whole) - added(0)) * (portfolioRmd / whole);
}
