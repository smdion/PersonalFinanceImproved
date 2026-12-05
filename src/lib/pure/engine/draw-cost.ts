/** What a year's draw costs: one rule for the solver's sizing, the year's settlement and a gap year. */
import { roundToCents } from "../../utils/math";
import { drawNiit } from "../tax/niit";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";
import { taxableSSFor, type ComputeTaxFromSlotsResult } from "./tax-estimation";

/** The year's ordinary income beside its draw: its wages (pay less the payroll money income tax
 *  skips) and its Portfolio-parented parts' RMD. Each pays its own part of `taxAlone` (unrounded). */
export type IncomeBeside = {
  wages: number;
  portfolioRmd: number;
  taxAlone: number;
};

/** A year with no income beside its draw. */
export const NO_INCOME_BESIDE: IncomeBeside = {
  wages: 0,
  portfolioRmd: 0,
  taxAlone: 0,
};

/** The ordinary income beside the draw, as the year's tax reads it. */
export function ordinaryOf(pay: IncomeBeside): number {
  return pay.wages + pay.portfolioRmd;
}

/** The year's tax above what its income beside the draw pays: the part its draw adds, taken
 *  before either is rounded and rounded once. */
export function taxAboveIncomeBeside(
  priced: Pick<ComputeTaxFromSlotsResult, "unroundedTaxCost">,
  taxAlone: number,
): number {
  return roundToCents(unroundedTaxAbove(priced, taxAlone));
}

/** `taxAboveIncomeBeside` before its one rounding: what a further difference is taken from. */
export const unroundedTaxAbove = (
  priced: Pick<ComputeTaxFromSlotsResult, "unroundedTaxCost">,
  taxAlone: number,
) => Math.max(0, priced.unroundedTaxCost - taxAlone);

/** Social Security's surplus credited against a tax: never more than the tax
 *  (the surplus isn't banked). */
export function surplusCreditFor(ssSurplus: number, tax: number): number {
  return roundToCents(Math.min(ssSurplus, Math.max(0, tax)));
}

/** The draw's cost on the year's income beside it: the year's tax less that income's own, with the
 *  NIIT it adds (conversions out of MAGI) and its penalty; `netCost`, what the withdrawal itself
 *  must pay, credits Social Security's surplus against the tax. */
export function stackedDrawCost(args: {
  /** The year's draw priced with this ordinary income beside it. */
  price: (besideDraw: number) => ComputeTaxFromSlotsResult;
  pay: IncomeBeside;
  /** The year's gross Social Security, and the taxable share the first
   *  pricing reads; the share is then re-derived from that pricing's draw. */
  ssIncome: number;
  firstTaxableSS: number;
  filingStatus: ReturnFilingStatus | null | undefined;
  ssSurplus: number;
}) {
  const { price, pay, ssIncome, filingStatus } = args;
  const beside = ordinaryOf(pay);
  let taxableSS = args.firstTaxableSS;
  let priced = price(beside + taxableSS);
  // No filing status: the first share stands.
  if (filingStatus && ssIncome > 0) {
    // The share before the year's conversion, which is priced after the draw.
    taxableSS = taxableSSFor(ssIncome, beside, priced, filingStatus, 0);
    priced = price(beside + taxableSS);
  }
  // The NIIT's MAGI counts the income beside the draw (IRC § 1411(d)).
  const niit = drawNiit(priced, beside + taxableSS, filingStatus);
  const incomeTax = taxAboveIncomeBeside(priced, pay.taxAlone);
  const taxCost = roundToCents(incomeTax + niit);
  const totalCost = roundToCents(taxCost + priced.penaltyCost);
  return {
    pay,
    /** The ordinary income beside the draw (`ordinaryOf`). */
    beside,
    priced,
    taxableSS,
    /** The income tax the draw adds, NIIT aside. */
    incomeTax,
    /** Social Security's part of it: its taxable share at the year's rate (the slot's tax less
     *  the income beside the draw's share), rounded once. */
    ssTaxCost: roundToCents(taxableSS * priced.actualTraditionalRate),
    taxCost,
    /** `taxCost` before rounding: a Portfolio RMD's tax share is taken from it (`portfolioRmdTax`). */
    unroundedTaxCost: unroundedTaxAbove(priced, pay.taxAlone) + niit,
    penaltyCost: priced.penaltyCost,
    totalCost,
    netCost: roundToCents(
      totalCost - surplusCreditFor(args.ssSurplus, taxCost),
    ),
  };
}
