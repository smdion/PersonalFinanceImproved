/** A Roth conversion's room under the next IRMAA cliff. */
import { roundToCents } from "../../utils/math";
import {
  getNextIrmaaCliff,
  type IrmaaBracket,
} from "../../config/irmaa-tables";
import type { ReturnFilingStatus } from "@/lib/config/filing-status";
import { yearMagi } from "@/lib/pure/tax/year-income";
import {
  conversionIncome,
  type ConversionIncome,
  type ConversionYear,
} from "./conversion-income";
import {
  conversionTaxOf,
  largestFitting,
  type ConversionTaxTables,
  type ConversionTaxTerms,
} from "./conversion-tax";
import { countReachingAgeRule } from "@/lib/pure/household/age";

/** Whether anyone is on Medicare in the premium year that reads `year`'s
 *  MAGI, two years on (42 USC 1395r(i)(4)(B)(i)): only an enrollee pays
 *  IRMAA, so without one a conversion can't raise a premium. */
export function premiumYearHasEnrollee(
  perPersonBirthYears: readonly number[] | undefined,
  age: number,
  year: number,
): boolean {
  return (
    countReachingAgeRule(perPersonBirthYears, age + 2, "medicare", year + 2) > 0
  );
}

/** What the cap reads: its terms when on (`irmaaCapTerms`), the return's status, and the
 *  conversion's tax terms, whose sale's gains count in MAGI. */
type CapInput = {
  irmaa?: { brackets: Record<string, IrmaaBracket[]>; year: ConversionYear };
  filingStatus?: ReturnFilingStatus | null;
  taxTerms?: ConversionTaxTerms;
};

/** How the year prices the conversion's tax (`conversionTaxOf`'s terms). */
type ConversionPricing = {
  yearTaxableIncome: number;
  tables: ConversionTaxTables;
  income: Pick<ConversionIncome, "added" | "taxableSS">;
};

/** `conversion` under the IRMAA cap, when on: cut to the largest conversion whose MAGI (itself, the
 *  gains its tax sale realizes and the benefits both make taxable) stays at or under the next
 *  cliff above the year's; `capped` when the cap cut it. */
export function irmaaConversionCap(
  { irmaa, filingStatus, taxTerms }: CapInput,
  conversion: number,
  pricing: ConversionPricing,
): { conversion: number; capped: boolean } {
  const uncut = { conversion, capped: false };
  if (!irmaa || !filingStatus || conversion <= 0) return uncut;
  const { yearTaxableIncome, tables, income } = pricing;
  const taxOf = conversionTaxOf(
    yearTaxableIncome,
    tables,
    income,
    taxTerms?.tax,
  );
  const cap = capUnderCliff(
    irmaa.year,
    filingStatus,
    irmaa.brackets,
    taxTerms && ((c) => taxTerms.saleGainsOf(taxOf(c))),
  );
  return cap != null && cap < conversion
    ? { conversion: cap, capped: true }
    : uncut;
}

/** The largest conversion, in cents, whose MAGI (itself, the gains its tax sale realizes,
 *  `saleGainsAt`, and the benefits both make taxable) keeps the year's IRMAA MAGI at or under the
 *  next cliff above it; null when no cliff lies above. */
function capUnderCliff(
  year: ConversionYear,
  filingStatus: ReturnFilingStatus,
  irmaaBrackets: Record<string, IrmaaBracket[]>,
  saleGainsAt: ((conversion: number) => number) | undefined,
): number | null {
  const income = conversionIncome(year);
  const magiWithoutConversion = yearMagi(
    {
      wages: year.wages,
      traditionalDraws: year.totalTraditionalWithdrawal,
      rothConversions: 0,
      rothTaxableGrowth: year.rothTaxableGrowth,
      realizedGains: year.brokerageGainsPortion,
      socialSecurity: { taxable: year.socialSecurity.taxable },
    },
    "irmaa",
  );
  const nextCliff = getNextIrmaaCliff(
    magiWithoutConversion,
    filingStatus,
    irmaaBrackets,
  );
  if (nextCliff == null) return null;
  // A grown cliff keeps its fractions, so the nearest cent can land MAGI up
  // to half a cent over it and charge the whole tier: take a cent off then.
  const headroom = roundToCents(Math.max(0, nextCliff - magiWithoutConversion));
  const alone = income.within(
    roundToCents(magiWithoutConversion + headroom) > nextCliff
      ? roundToCents(Math.max(0, headroom - 0.01))
      : headroom,
  );
  if (!saleGainsAt) return alone;
  // The sale's gains rise with the conversion, so the cap is at most the conversion's alone.
  const fits = (c: number) =>
    roundToCents(magiWithoutConversion + income.added(c + saleGainsAt(c))) <=
    nextCliff;
  return fits(alone) ? alone : largestFitting(alone, fits);
}
