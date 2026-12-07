import { roundToCents } from "../../../utils/math";
import { computeNiit } from "../../tax/niit";
import {
  getLtcgRate,
  scheduleDGainsTax,
  ltcgStackBase,
} from "@/lib/pure/tax/ltcg";
import { estimateEffectiveTaxRate } from "../tax-estimation";
import { unroundedTaxAbove } from "../draw-cost";
import type { ConversionTaxOnTop, ConversionTaxTerms } from "../conversion-tax";
import { yearMagi } from "@/lib/pure/tax/year-income";
import { retirementBrokerageBasisRatio } from "../brokerage-basis";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";
import type { DecumulationFlow } from "./tax-year-settlement";
import { pricedYearIncome } from "./whole-tax-year";

/** The flow once the conversion year is re-priced: what the shortfall and
 *  the cliff checks read. */
export type RepricedFlow = DecumulationFlow & {
  repriced: ReturnType<typeof repriceConversionYear>;
};

/** The priced year's terms the re-pricing reads. */
type PricedTerms = Pick<DecumulationFlow, "rmd" | "priced" | "parts">;

/** A conversion, the year's taxable benefits with it, and the gains its tax sale realizes. */
type Converted = {
  rothConversionAmount: number;
  taxableSSWithConversion: number;
  saleGains: number;
};

/** The year's conversion as made: its whole tax, and the gains selling that tax realizes. */
type PaidConversion = Omit<Converted, "saleGains"> & {
  rothConversionTaxCost: number;
  saleGainsOf: (sold: number) => number;
};

/** Passes before the search. Passes from below settle on the least paying sale; they slow as a
 *  sold dollar's added tax nears a dollar, so only a rate above about 99% reaches the search,
 *  whose paying sale is not proven least where paying isn't monotone in the sale. */
const SALE_PASSES = 2000;
/** Doublings of the search's upper bound: past them, the tax rises faster than the sale for good. */
const SALE_BOUND_DOUBLINGS = 60;

/** The settled sale's exact tax: from `start` (the ordinary tax), each pass sells the whole cents
 *  of the tax the last sale left, rising to the least sale that pays its own tax. Passes that don't
 *  settle hand over to a search between the last sale and a doubled bound that pays its tax. */
export function settledSaleTax(
  start: number,
  exactAt: (sold: number) => number,
) {
  return settleSale(start, exactAt).tax;
}

/** The settled sale's exact tax, passes from `from`: the ordinary tax, or any sale proven no larger
 *  than the least paying one. `least` is the settled sale when passes settled it, so it is proven. */
function settleSale(from: number, exactAt: (sold: number) => number) {
  const taxAt = (sold: number) => {
    const exact = exactAt(sold);
    if (!Number.isFinite(exact))
      throw new Error("A Roth conversion's tax sale priced to no number");
    return exact;
  };
  let sold = roundToCents(from);
  let exact = taxAt(sold);
  for (let pass = 1; pass < SALE_PASSES; pass++) {
    const next = roundToCents(exact);
    if (next === sold) return { tax: exact, least: sold };
    sold = next;
    exact = taxAt(sold);
  }
  // `short` (cents) is the last pass's sale, the only proven short one; `pays` pays its own tax.
  let short = Math.round(sold * 100);
  const paysItself = (cents: number) =>
    Math.round(roundToCents(taxAt(cents / 100)) * 100) <= cents;
  if (paysItself(short)) return { tax: exact, least: sold };
  let step = Math.max(1, Math.round(exact * 100) - short);
  let pays = short + step;
  for (let doubling = 0; !paysItself(pays); doubling++) {
    if (doubling === SALE_BOUND_DOUBLINGS)
      throw new Error("A Roth conversion's tax sale never pays its own tax");
    step *= 2;
    pays = short + step;
  }
  while (pays - short > 1) {
    const mid = Math.floor((short + pays) / 2);
    if (paysItself(mid)) pays = mid;
    else short = mid;
  }
  return { tax: taxAt(pays / 100), least: undefined };
}

/** One year's sales: each conversion's passes start from the largest sale passes settled for a
 *  conversion no larger, which is no larger than this one's least paying sale. Where paying is
 *  monotone in the sale, they settle on the sale passes from the ordinary tax settle on. */
export function yearSaleSettler() {
  const proven: { conversion: number; least: number }[] = [];
  return (
    conversion: number,
    start: number,
    exactAt: (sold: number) => number,
  ) => {
    let from = roundToCents(start);
    for (const prior of proven)
      if (prior.conversion <= conversion) from = Math.max(from, prior.least);
    const { tax, least } = settleSale(from, exactAt);
    if (least !== undefined) proven.push({ conversion, least });
    return tax;
  };
}

/** The conversion year re-priced: the row keeps the tax its draw was sized for, and the
 *  conversion's tax (`conversionTaxOnTop`) carries all it adds, gains tax and NIIT included. */
export function repriceConversionYear(
  ctx: ProjectionContext,
  thisYear: DecumulationYear,
  flow: PricedTerms & { conversion: PaidConversion },
) {
  const { conversion } = flow;
  const saleGains = conversion.saleGainsOf(conversion.rothConversionTaxCost);
  // The year's income holds the sale's gains, and benefits taxable with them, as the IRMAA cap reads.
  const year = {
    ...priceConversionYear(ctx, thisYear, flow, { ...conversion, saleGains }),
    saleGains,
  };
  if (conversion.rothConversionAmount <= 0) return year;
  const drawOnly = priceConversionYear(ctx, thisYear, flow, noConversion(flow));
  return { ...year, taxCost: drawOnly.taxCost };
}

/** The year with no conversion: its benefits taxable as the draw was priced. */
const noConversion = (flow: PricedTerms): Converted => ({
  rothConversionAmount: 0,
  taxableSSWithConversion: flow.priced.taxableSS,
  saleGains: 0,
});

/** A conversion's whole tax: its ordinary tax plus what it adds to the year's gains tax and NIIT,
 *  the gains its own tax sale realizes (the Retirement brokerage's, at average cost) included.
 *  That sale pays its own tax too, so it is found in passes from the ordinary tax up. */
export function conversionTaxOnTop(
  ctx: ProjectionContext,
  state: Pick<ProjectionLoopState, "indBalance" | "brokBasis">,
  thisYear: DecumulationYear,
  flow: PricedTerms,
): ConversionTaxTerms {
  const drawOnly = priceConversionYear(ctx, thisYear, flow, noConversion(flow));
  const ratio = retirementBrokerageBasisRatio(
    ctx.indAccounts,
    ctx.indKey,
    state.indBalance,
    state.brokBasis,
  );
  // The ratio of the parts that pay the tax (`payConversionTaxFromParts`); with none, nothing sells.
  const gainShare = Math.max(0, 1 - (ratio ?? 1));
  const saleGainsOf = (sold: number) => roundToCents(sold * gainShare);
  // Exact (unrounded), and rising with the conversion: its ordinary tax, gains tax, NIIT and sale
  // all do, so `conversionTaxPaid` bisects for the largest conversion the cash covers.
  const settle = yearSaleSettler();
  const tax: ConversionTaxOnTop = (conversion, withSale) => {
    const exactAt = (sold: number) => {
      const saleGains = saleGainsOf(sold);
      const year = withSale(saleGains);
      return (
        year.exactOrdinaryTax +
        priceConversionYear(ctx, thisYear, flow, {
          rothConversionAmount: conversion,
          taxableSSWithConversion: year.taxableSS,
          saleGains,
        }).unroundedTaxCost -
        drawOnly.unroundedTaxCost
      );
    };
    // The sale is whole cents, so passes compare cents; the tax is the settled sale's.
    return settle(conversion, withSale(0).exactOrdinaryTax, exactAt);
  };
  return { tax, saleGainsOf };
}

/** The year's tax with `conversion`: the gains (the draw's and its tax sale's) re-priced on the
 *  ordinary income it adds, then NIIT on the year's MAGI. */
function priceConversionYear(
  ctx: ProjectionContext,
  thisYear: DecumulationYear,
  flow: PricedTerms,
  conversion: Converted,
) {
  const { filingStatus } = ctx.input;
  const { tables } = thisYear;
  const { grownLtcgBrackets } = tables;
  const taxRates = {
    ...thisYear.taxRates,
    taxBrackets: tables.grownTaxBrackets,
  };
  const { taxFromSlots, priceTax, taxableSS } = flow.priced;
  // The deduction priceYearTax priced the year with (the conversion's too).
  const grownStandardDeduction = flow.priced.standardDeduction;
  const { actualTaxableIncome } = flow.parts;
  const { rothConversionAmount, taxableSSWithConversion } = conversion;
  const { saleGains } = conversion;
  const brokerageGainsPortion = flow.parts.brokerageGainsPortion + saleGains;
  let brokerageTaxCost = taxFromSlots.brokerageTaxCost;
  // The year's tax before its one rounding: the row's is the part above the pay's own tax.
  let unroundedTax = taxFromSlots.unroundedTaxCost;
  // Roth conversions are ordinary income, with the benefits they make taxable,
  // and can push the gains into a higher LTCG bracket: the gains are re-priced
  // on the revised ordinary income, and the shown rate reads it as taxable income.
  let postConversionLtcgRate: number;
  const ordinaryWithConversion =
    actualTaxableIncome +
    rothConversionAmount +
    (taxableSSWithConversion - taxableSS);
  const revised = ltcgStackBase(
    ordinaryWithConversion,
    grownStandardDeduction,
    brokerageGainsPortion,
  );
  const revisedOrdinary = revised.ordinaryTaxable;
  const stackTop = revised.top;
  if (rothConversionAmount > 0 && filingStatus && brokerageGainsPortion > 0) {
    brokerageTaxCost = roundToCents(
      scheduleDGainsTax(
        ordinaryWithConversion,
        brokerageGainsPortion,
        filingStatus,
        {
          ...taxRates,
          standardDeduction: grownStandardDeduction,
          ltcgBrackets: grownLtcgBrackets,
        },
        estimateEffectiveTaxRate,
      ),
    );
    // Marginal rate at the top of the gains stack — display only, tax is in brokerageTaxCost
    postConversionLtcgRate = getLtcgRate(
      stackTop,
      filingStatus,
      grownLtcgBrackets,
    );
    // Re-priced through the same computeTaxFromSlots call, never a hand copy; the
    // benefits the conversion makes taxable are taxed in the conversion's tax.
    unroundedTax = priceTax(taxableSS, brokerageTaxCost).unroundedTaxCost;
  } else {
    // With no filing status the tax sale's gains pay the flat rate, as the draw's do.
    if (saleGains > 0)
      unroundedTax = priceTax(
        taxableSS,
        brokerageGainsPortion * taxRates.brokerage,
      ).unroundedTaxCost;
    // Display-only: marginal bracket at the ceiling of the gains stack.
    // No tax is actually computed from this value.
    postConversionLtcgRate =
      brokerageGainsPortion > 0 && filingStatus
        ? getLtcgRate(stackTop, filingStatus, grownLtcgBrackets)
        : brokerageGainsPortion > 0
          ? taxRates.brokerage
          : filingStatus
            ? getLtcgRate(revisedOrdinary, filingStatus, grownLtcgBrackets)
            : taxRates.brokerage;
  }

  // The work months' pay pays its own tax: the row's is what the draws and conversion add.
  const taxAbove = unroundedTaxAbove(
    { unroundedTaxCost: unroundedTax },
    flow.priced.cost.pay.taxAlone,
  );
  const income = {
    ...pricedYearIncome(thisYear, flow, conversion),
    realizedGains: brokerageGainsPortion,
  };
  // --- NIIT (Net Investment Income Tax, 3.8% surtax) ---
  // Applies to lesser of net investment income or MAGI exceeding threshold.
  // Roth conversions raise MAGI but are NOT net investment income.
  const currentYearMagi = yearMagi(income, "niit");
  const niitAmount = filingStatus
    ? computeNiit(currentYearMagi, brokerageGainsPortion, filingStatus)
    : 0;
  // NIIT is its own cent line; the year's tax is rounded once.
  const unroundedTaxCost = taxAbove + niitAmount;
  const taxCost = roundToCents(unroundedTaxCost);

  return {
    taxCost,
    unroundedTaxCost,
    postConversionLtcgRate,
    income,
    niitAmount,
  };
}
