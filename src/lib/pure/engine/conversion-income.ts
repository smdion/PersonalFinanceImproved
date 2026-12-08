/** A Roth conversion's income: the conversion and the Social Security it makes taxable. A
 *  conversion is gross income (IRC § 408A(d)(3)), so it enters provisional income (Pub 915). */
import { roundToCents } from "../../utils/math";
import { taxableSSFor, type ComputeTaxFromSlotsResult } from "./tax-estimation";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";

/** What a conversion adds to the year's ordinary income, and the year's benefits with it. `beside`
 *  is the income added beside the year's: a conversion, and its tax sale's gains (Pub 915 line 3
 *  sums them into provisional income). */
export interface ConversionIncome {
  /** The year's taxable benefits with `beside` added. */
  taxableSS: (beside: number) => number;
  /** `beside` plus the benefits it makes taxable. */
  added: (beside: number) => number;
  /** The ordinary income a conversion adds with its tax sale's `gains` beside it: itself and the
   *  benefits both make taxable (the gains are taxed as gains, above the bands). */
  ordinary: (conversion: number, gains: number) => number;
  /** The largest whole-cent conversion whose added income is at most `income`. */
  within: (income: number) => number;
}

/** The year's income before the conversion, as it was priced. */
export type ConversionYear = Pick<
  ComputeTaxFromSlotsResult,
  "totalTraditionalWithdrawal" | "rothTaxableGrowth" | "brokerageGainsPortion"
> & {
  /** The year's gross benefits, and their taxable share as priced before the conversion. */
  socialSecurity: { gross: number; taxable: number };
  wages: number;
  filingStatus?: ReturnFilingStatus | null;
};

/** The year's conversion income, from the income it was priced on. */
export function conversionIncome(year: ConversionYear): ConversionIncome {
  const { gross, taxable } = year.socialSecurity;
  const { filingStatus } = year;
  // No benefits, or no filing status to tax them by: the priced share stands.
  if (!filingStatus || gross <= 0) {
    return {
      taxableSS: () => taxable,
      added: (beside) => beside,
      ordinary: (conversion) => conversion,
      within: (income) => income,
    };
  }
  // Every share, the one before the conversion included, is read from the one rule.
  const shareAt = (beside: number) =>
    taxableSSFor(gross, year.wages, year, filingStatus, beside);
  const before = shareAt(0);
  const added = (beside: number) =>
    roundToCents(beside + shareAt(beside) - before);
  return {
    taxableSS: shareAt,
    added,
    ordinary: (conversion, gains) =>
      roundToCents(added(conversion + gains) - gains),
    // Added income rises 1, 1.5 or 1.85 a dollar and is at least the
    // conversion: search the whole cents up to `income`.
    within: (income) =>
      Number.isFinite(income)
        ? largestFitting(Math.max(0, income), (c) => added(c) <= income)
        : income,
  };
}

/** The largest whole-cent amount, at most `upTo`, that `fits` (0 when none); `fits` holds for every
 *  amount below one it holds for, as a tax that rises with the conversion does. */
export function largestFitting(
  upTo: number,
  fits: (amount: number) => boolean,
) {
  let over = Math.round(upTo * 100) + 1;
  let fitting = 0;
  if (!fits(0)) return 0;
  while (over - fitting > 1) {
    const mid = Math.floor((fitting + over) / 2);
    if (fits(mid / 100)) fitting = mid;
    else over = mid;
  }
  return fitting / 100;
}
