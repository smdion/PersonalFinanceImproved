/** The year's IRMAA charge, settled once from the tax year its premiums read. */
import { roundToCents } from "../../../utils/math";
import {
  checkHouseholdIrmaa,
  countMedicareWithoutPartD,
} from "../household-irmaa";
import { irmaaLookbackYear, type IrmaaTaxYear } from "./irmaa-lookback";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** A year's surcharge for every person 65+ (Part B's only, off Part D), the
 *  on-top part, and the tax year it read (known at the year's start if earlier); `warnings` names
 *  a conversion there that crossed a tier and, for a worked year, SSA-44. */
export type IrmaaCharge = {
  cost: number;
  onTop: number;
  taxYear: IrmaaTaxYear;
  atYearStart: boolean;
  warnings: string[];
};

/** The charge that reads `taxYear`'s MAGI. */
export function settleIrmaaCharge(
  ctx: ProjectionContext,
  thisYear: DecumulationYear,
  taxYear: IrmaaTaxYear,
): IrmaaCharge {
  const { input } = ctx;
  const { irmaaCost, warnings } = checkHouseholdIrmaa({
    filingStatus: input.filingStatus,
    personsAge65Plus: thisYear.personsAge65Plus,
    personsAge65PlusWithoutPartD: countMedicareWithoutPartD(
      input.people,
      thisYear.year,
    ),
    projectedMagi: taxYear.magi,
    magiTaxYear: taxYear.year,
    rothConversionAmount: taxYear.rothConversion,
    irmaaBrackets: thisYear.tables.grownIrmaaBracketsForCheck,
  });
  // A retired year 0 pays its share of the year's premiums, in cents (UD-01).
  const share = thisYear.setup.spendingShare;
  const cost = share < 1 ? roundToCents(irmaaCost * share) : irmaaCost;
  const onTop = input.irmaaOnTopOfBudget === true ? cost : 0;
  const atYearStart = taxYear.year < thisYear.year;
  if (taxYear.worked && cost > 0)
    warnings.push(workedYearNote(thisYear.year, taxYear, cost));
  return { cost, onTop, taxYear, atYearStart, warnings };
}

/** A surcharge read from a working year's wages: stopping work is a
 *  life-changing event, so Form SSA-44 asks SSA to read a later year
 *  (20 CFR 418.1205). */
function workedYearNote(
  year: number,
  taxYear: IrmaaTaxYear,
  cost: number,
): string {
  const dollars = (n: number) => `$${Math.round(n).toLocaleString()}`;
  return `IRMAA ${year}: ${dollars(cost)} surcharge from ${taxYear.year} working-year income (${dollars(taxYear.magi)} MAGI). Stopping work is a life-changing event: file Form SSA-44 and Social Security can use your lower income instead.`;
}

/** The charge known at the year's start, from the tax year it reads.
 *  Absent until one is known; the year then settles it from its own. */
export function yearStartIrmaaCharge(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
): IrmaaCharge | undefined {
  const taxYear = irmaaLookbackYear(
    state.taxYears,
    thisYear.year,
    ctx.input.asOfDate.getFullYear(),
  );
  return taxYear && settleIrmaaCharge(ctx, thisYear, taxYear);
}

/** What of the charge a need-sized year's need holds: the on-top part once
 *  it is known at the year's start; a withdrawal-sized year's need is what
 *  its withdrawal delivers, so none. */
export function irmaaInNeed(
  charge: IrmaaCharge | undefined,
  state: { portfolioWithdrawal: number | null },
): number {
  return charge?.atYearStart && state.portfolioWithdrawal === null
    ? charge.onTop
    : 0;
}

/** The on-top charge known at the year's start that the need leaves out (a
 *  withdrawal-sized year's): owed before RMD money past the need is
 *  reinvested. A charge read from the year's own MAGI comes after it. */
export function irmaaOutsideNeed(
  charge: IrmaaCharge | undefined,
  state: { portfolioWithdrawal: number | null },
): number {
  return charge?.atYearStart && irmaaInNeed(charge, state) === 0
    ? charge.onTop
    : 0;
}

/** What the year pays of its on-top charge from what it has (delivered plus Social Security,
 *  RMD money reinvested included), and the unpaid rest: unmet need, unless the need holds it.
 *  `paidFromExcess`: a charge read from the year's own MAGI, paid from its excess first. */
export function payIrmaaCharge(
  charge: IrmaaCharge,
  state: { portfolioWithdrawal: number | null },
  thisYear: Pick<DecumulationYear, "ssIncome">,
  year: { deliveredAfterTax: number },
) {
  const spendable = year.deliveredAfterTax + thisYear.ssIncome;
  const paid = Math.min(charge.onTop, Math.max(0, spendable));
  const inNeed = irmaaInNeed(charge, state) > 0;
  const unpaid = inNeed ? 0 : roundToCents(charge.onTop - paid);
  return { paid, unpaid, paidFromExcess: charge.atYearStart ? 0 : paid };
}
