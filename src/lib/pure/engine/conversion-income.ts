/** A Roth conversion's income: the conversion and the Social Security it makes taxable. A
 *  conversion is gross income (IRC § 408A(d)(3)), so it enters provisional income (Pub 915). */
import { roundToCents } from "../../utils/math";
import { taxableSSFor, type ComputeTaxFromSlotsResult } from "./tax-estimation";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";

/** What a conversion adds to the year's ordinary income, and the year's benefits with it. */
export interface ConversionIncome {
  /** The year's taxable benefits with `conversion` converted. */
  taxableSS: (conversion: number) => number;
  /** `conversion` plus the benefits it makes taxable. */
  added: (conversion: number) => number;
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
      added: (conversion) => conversion,
      within: (income) => income,
    };
  }
  // Every share, the one before the conversion included, is read from the one rule.
  const shareAt = (conversion: number) =>
    taxableSSFor(gross, year.wages, year, filingStatus, conversion);
  const before = shareAt(0);
  const added = (conversion: number) =>
    roundToCents(conversion + shareAt(conversion) - before);
  return {
    taxableSS: shareAt,
    added,
    within: (income) => {
      if (!Number.isFinite(income)) return income;
      // Added income rises 1, 1.5 or 1.85 a dollar and is at least the
      // conversion: search the whole cents up to `income`.
      let fits = 0;
      let over = Math.round(Math.max(0, income) * 100) + 1;
      while (over - fits > 1) {
        const mid = Math.floor((fits + over) / 2);
        if (added(mid / 100) <= income) fits = mid;
        else over = mid;
      }
      return fits / 100;
    },
  };
}
