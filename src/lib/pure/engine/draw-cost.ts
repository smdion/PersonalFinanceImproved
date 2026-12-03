/** What a year's draw costs: one rule for the solver's sizing, the year's settlement and a gap year. */
import { roundToCents } from "../../utils/math";
import { drawNiit } from "../tax/niit";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";
import { taxableSSFor, type ComputeTaxFromSlotsResult } from "./tax-estimation";

/** The year's wages beside its draw (pay less the payroll money income tax
 *  skips), and the tax they owe alone, which the pay itself pays. */
export type IncomeBeside = { wages: number; taxAlone: number };

/** A year with no wages: every retirement year but one with work months. */
export const NO_INCOME_BESIDE: IncomeBeside = { wages: 0, taxAlone: 0 };

/** The year's tax above what its wages owe alone: the part its draw adds. */
export function taxAboveIncomeBeside(tax: number, taxAlone: number): number {
  return roundToCents(Math.max(0, tax - taxAlone));
}

/** Social Security's surplus credited against a tax: never more than the tax
 *  (the surplus isn't banked). */
export function surplusCreditFor(ssSurplus: number, tax: number): number {
  return roundToCents(Math.min(ssSurplus, Math.max(0, tax)));
}

/** The draw's cost on the year's wages: the year's tax less the wages' own, with the NIIT it adds
 *  (conversions out of MAGI) and its penalty; `netCost`, what the withdrawal itself must pay,
 *  credits Social Security's surplus against the tax. */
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
  const { wages } = pay;
  let taxableSS = args.firstTaxableSS;
  let priced = price(wages + taxableSS);
  // No filing status: the first share stands.
  if (filingStatus && ssIncome > 0) {
    // The share before the year's conversion, which is priced after the draw.
    taxableSS = taxableSSFor(ssIncome, wages, priced, filingStatus, 0);
    priced = price(wages + taxableSS);
  }
  // The NIIT's MAGI counts the wages beside the draw (IRC § 1411(d)).
  const niit = drawNiit(priced, wages + taxableSS, filingStatus);
  const incomeTax = taxAboveIncomeBeside(priced.taxCost, pay.taxAlone);
  const taxCost = roundToCents(incomeTax + niit);
  const totalCost = roundToCents(taxCost + priced.penaltyCost);
  return {
    pay,
    priced,
    taxableSS,
    /** The income tax the draw adds, NIIT aside. */
    incomeTax,
    /** Social Security's part of it: the ordinary income's tax at the
     *  year's rate, less the wages' share. */
    ssTaxCost: roundToCents(
      priced.ssTaxCost - wages * priced.actualTraditionalRate,
    ),
    taxCost,
    penaltyCost: priced.penaltyCost,
    totalCost,
    netCost: roundToCents(
      totalCost - surplusCreditFor(args.ssSurplus, taxCost),
    ),
  };
}
