/** The IRMAA lookback: premium year N reads tax year N−2's MAGI
 *  (42 USC 1395r(i)(4)(B)(i); 20 CFR 418.1135). */
import { yearMagi, type YearIncome } from "@/lib/pure/tax/year-income";

/** One tax year as IRMAA reads it: its MAGI, the Roth conversion in it, and
 *  whether it was worked (it had wages). */
export type IrmaaTaxYear = {
  year: number;
  magi: number;
  rothConversion: number;
  worked: boolean;
};

/** The projection's recorded tax years so far: each one's whole income, by year. */
export type TaxYears = ReadonlyMap<number, YearIncome>;

/** The tax year premium year `year` reads: year − 2 once recorded. A year
 *  before the plan's first reads that first year when it was worked: the
 *  nearest return Ledgr has (the law reads three years back, 418.1135(b)). */
export function irmaaLookbackYear(
  taxYears: TaxYears,
  year: number,
  planStartYear: number,
): IrmaaTaxYear | undefined {
  const lookback = year - 2 >= planStartYear;
  const read = lookback ? year - 2 : planStartYear;
  const income = taxYears.get(read);
  const own = income && irmaaTaxYear(read, income);
  return lookback || own?.worked ? own : undefined;
}

/** A year's income as the tax year IRMAA reads. */
export const irmaaTaxYear = (year: number, income: YearIncome) => ({
  year,
  magi: yearMagi(income, "irmaa"),
  rothConversion: income.rothConversions,
  worked: income.wages > 0,
});
