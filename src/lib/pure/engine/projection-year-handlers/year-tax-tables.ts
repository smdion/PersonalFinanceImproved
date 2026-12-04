/** A retired or gap year's tax tables, grown to the year. */
import {
  growIrmaaBrackets,
  growLtcgBrackets,
  growWithholdingBrackets,
  taxTableYears,
  yearTaxRates,
} from "../bracket-growth";
import { irmaaTopTierVintage } from "../../../config/irmaa-tables";
import { yearStandardDeduction } from "./year-deduction";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/** The year's own tax year's tables, each grown from its table year: brackets,
 *  the standard deduction, LTCG and IRMAA brackets, and the ACA cliff's factor. */
export function growYearTaxTables(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  year: number,
  age: number,
) {
  const allYears = ctx.input.decumulationDefaults.distributionTaxRates;
  const taxRates = yearTaxRates(allYears, year);
  // Inflation-indexed, so each grows from its own table year (bracket-growth.ts
  // says why NIIT and Social Security thresholds stay flat).
  const tableYears = taxTableYears(taxRates);
  const taxGrowth = ctx.inflation.growthSinceVintage(
    year,
    tableYears.standardDeduction,
  );
  const bracketGrowth = ctx.inflation.growthSinceVintage(
    year,
    tableYears.brackets,
  );
  const grownTaxBrackets = taxRates.taxBrackets
    ? growWithholdingBrackets(taxRates.taxBrackets, bracketGrowth)
    : undefined;
  const { grownStandardDeduction } = yearStandardDeduction(
    ctx.input.perPersonBirthYears,
    year,
    age,
    taxRates,
    state.incomeHistory,
    taxGrowth,
  );
  // LTCG brackets, grown from their own year.
  const grownLtcgBrackets = growLtcgBrackets(
    taxRates.ltcgBrackets,
    ctx.inflation.growthSinceVintage(year, tableYears.ltcg),
  );

  // IRMAA brackets, two tables: this year's (the surcharge checked now) and
  // year + 2's (the conversion cap: this year's MAGI sets that year's premium);
  // the top tier's threshold grows from its own first indexed year.
  const irmaaFor = (rates: typeof taxRates, ahead: number) => {
    const from = taxTableYears(rates).irmaa;
    return growIrmaaBrackets(
      rates.irmaaBrackets,
      ctx.inflation.growthSinceVintage(year, from, ahead),
      ctx.inflation.growthSinceVintage(year, irmaaTopTierVintage(from), ahead),
    );
  };
  const grownIrmaaBracketsForCheck = irmaaFor(taxRates, 0);
  const grownIrmaaBracketsForCap = irmaaFor(
    yearTaxRates(allYears, year + 2),
    2,
  );

  // The ACA cliff (400% FPL) from its coverage year: one factor, since the
  // credit reads the coverage year's own income, no lookback.
  const fplGrowthFactor = ctx.inflation.growthSinceVintage(
    year,
    tableYears.fpl,
  );

  return {
    grownTaxBrackets,
    grownStandardDeduction,
    grownLtcgBrackets,
    grownIrmaaBracketsForCheck,
    grownIrmaaBracketsForCap,
    fplGrowthFactor,
  };
}
