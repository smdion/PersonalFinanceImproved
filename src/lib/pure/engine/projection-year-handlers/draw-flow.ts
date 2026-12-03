/** A year's draw once sized: routed, each RMD enforced, followed to each account, and priced.
 *  A retirement year and a gap year both take it this way. */
import { roundToCents, sumBy } from "../../../utils/math";
import { computeTaxFromSlots } from "../tax-estimation";
import { stackedDrawCost } from "../draw-cost";
import { enforceYearRmd } from "./rmd-step";
import type { yearRmdAndQcd } from "./year-rmd-qcd";
import { distributeYearDraws, routeYearDraw } from "./year-draws";
import type {
  DrawNeed,
  DrawYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The year's RMDs: each owner's owed, the QCD, and what routing takes first. */
type YearRmds = ReturnType<typeof yearRmdAndQcd>;

/** The sized draw routed (each RMD first), each RMD enforced on it, and followed to each
 *  account. With no RMD to take (`rmds` null) the routed draw's totals stand. */
export function takeYearDraw(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DrawYear,
  need: DrawNeed,
  rmds: YearRmds | null,
) {
  const route = routeYearDraw(ctx, state, thisYear, need, rmds?.rmdFloor ?? []);
  const rmd = rmds
    ? enforceYearRmd(ctx, state, thisYear, route, rmds.owed, rmds.qcd)
    : routedTotals(route.slots);
  const drawn = distributeYearDraws(ctx, state, thisYear, { route, rmd });
  return { route, rmd, drawn };
}

/** What pricing a year's draw reads: its need and the draw taken. */
export type DrawPricing = ReturnType<typeof takeYearDraw> & {
  need: DrawNeed & { ssSurplus: number };
};

/** The year's tax from its routed (post-RMD) draws, with Social Security's
 *  taxable share re-derived from that income; priceTax re-prices it later. */
export function priceYearTax(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DrawYear,
  flow: DrawPricing,
) {
  const { filingStatus } = ctx.input;
  const { balances } = state;
  const { taxRates, ssIncome } = thisYear;
  const { grownTaxBrackets, grownLtcgBrackets } = thisYear.tables;
  const standardDeduction = thisYear.tables.grownStandardDeduction; // all year
  const { slots } = flow.route;
  const { totalTraditionalWithdrawal, totalRothWithdrawal } = flow.rmd;
  const { rothTaxSplit, earlyWithdrawalPenalty } = flow.drawn;
  const { taxEstimate, ssSurplus, pay } = flow.need;
  // One pricing call, as withdrawal-solver.ts's estimate prices, used again after the conversion.
  const priceAt = (besideDraw: number, brokerageTaxCostOverride?: number) =>
    computeTaxFromSlots({
      slots,
      taxableSS: besideDraw,
      balances,
      taxRates: {
        ...taxRates,
        taxBrackets: grownTaxBrackets,
        standardDeduction,
        ltcgBrackets: grownLtcgBrackets,
      },
      filingStatus,
      // The post-RMD totals (RMD enforcement rounds as it adds; a sum of slots wouldn't match).
      totalTraditionalWithdrawal,
      totalRothWithdrawal,
      rothTaxableGrowth: rothTaxSplit.taxableGrowth,
      penaltyCost: earlyWithdrawalPenalty.penaltyCost,
      brokerageBasisRatio: thisYear.retirementBasisRatio,
      brokerageTaxCostOverride,
    });
  // Taxable Social Security from this year's post-RMD income, the year priced with it on the
  // wages: what the draw was sized to pay (as withdrawal-solver.ts). Muni interest isn't tracked.
  const cost = stackedDrawCost({
    price: priceAt,
    pay,
    ssIncome,
    firstTaxableSS: taxEstimate.taxableSS,
    filingStatus,
    ssSurplus,
  });
  const { taxableSS, priced: taxFromSlots } = cost;
  const priceTax = (ss: number, brokerageTaxCostOverride?: number) =>
    priceAt(cost.beside + ss, brokerageTaxCostOverride);
  return { priceTax, taxableSS, taxFromSlots, standardDeduction, cost };
}

/** The routed draw's totals with no RMD enforced on it. */
function routedTotals(
  slots: ReturnType<typeof routeYearDraw>["slots"],
): ReturnType<typeof enforceYearRmd> {
  const totalWithdrawal = roundToCents(sumBy(slots, (s) => s.withdrawal));
  return {
    totalWithdrawal,
    totalRothWithdrawal: roundToCents(sumBy(slots, (s) => s.rothWithdrawal)),
    totalTraditionalWithdrawal: roundToCents(
      sumBy(slots, (s) => s.traditionalWithdrawal),
    ),
    rmdDivisor: undefined,
    ownerRmd: null,
    rmdAdded: 0,
    rmdOverrodeRouting: false,
    rmdShortfallAmount: 0,
    rmdAmount: 0,
  };
}
