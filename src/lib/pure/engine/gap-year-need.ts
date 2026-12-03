/** What a gap year's pay leaves short of spending: pay, Social Security, contributions and tax. */
import { roundToCents, sumBy } from "../../utils/math";
import { additionalMedicareOwed } from "../paycheck/additional-medicare";
import { taxTableYears } from "./bracket-growth";
import { socialSecurityForYear } from "./social-security-income";
import { computeTaxableSS } from "./tax-estimation";
import { taxAloneOn } from "./projection-year-handlers/work-pay";
import type {
  ProjectionContext,
  ProjectionLoopState,
} from "./projection-year-handlers/types";
import type { growYearTaxTables } from "./projection-year-handlers/year-tax-tables";
import type { rmdIncomeByOwner } from "./projection-year-handlers/decumulation-income";

/** A working year's need before any draw (a gap year's spending its pay leaves short, else 0),
 *  the RMDs it owes, and the income and tax tables the draw is priced on. */
export function gapYearNeed(
  ctx: ProjectionContext,
  args: {
    year: number;
    age: number;
    /** The part of the year the plan covers (year 0 is partial). */
    fraction: number;
    /** The year's pay, per person, and budget: scaled to `fraction`. */
    payByPerson: readonly number[];
    budget: number;
    /** The employee's contributions, and the part W-2 wages leave out
     *  (`payrollTaxSkipped`: pre-tax and HSA payroll money). */
    employeeContributions: number;
    pretaxContributions: number;
    /** The year's tax tables, as a retired year's (65+ deductions included). */
    tables: ReturnType<typeof growYearTaxTables>;
    balances: ProjectionLoopState["balances"];
    /** A gap year draws for its spending; any other working year's pay covers it (need 0). */
    gapYear: boolean;
    /** Each owner's RMD owed this year, which the year's draw takes first. */
    owed: ReturnType<typeof rmdIncomeByOwner>;
  },
) {
  const { input } = ctx;
  const { year, age, fraction, payByPerson, budget, tables } = args;
  const { employeeContributions, pretaxContributions } = args;
  const pay = sumBy(payByPerson, (p) => p);
  const { decumulationDefaults, filingStatus } = input;
  const taxRates = decumulationDefaults.distributionTaxRates;

  const { ssIncome } = socialSecurityForYear(
    input,
    year,
    ctx.inflation.growth(year - input.asOfDate.getFullYear()),
    { spendingShare: fraction, planShare: fraction },
  );
  const wages = Math.max(0, pay - pretaxContributions);
  const taxableSsOn = (otherIncome: number) =>
    filingStatus ? computeTaxableSS(ssIncome, otherIncome, filingStatus) : 0;
  // The pay's tax with its taxable Social Security, as a retirement year's work months are priced.
  const taxOnIncome = taxAloneOn(
    ctx,
    args.balances,
    { taxRates, tables },
    wages + taxableSsOn(wages),
  );
  const { payrollTax } = input;
  const wageBase =
    payrollTax &&
    payrollTax.socialSecurityWageBase *
      ctx.inflation.growthSinceVintage(
        year,
        taxTableYears(taxRates).standardDeduction,
      );
  // Additional Medicare is the return's, on the household's combined
  // Medicare wages; its threshold is scaled to the year's part as the wage base.
  const surtax = payrollTax?.additionalMedicare;
  const payrollCost = payrollTax
    ? sumBy(
        payByPerson,
        (p) =>
          Math.min(p, wageBase! * fraction) * payrollTax.socialSecurityRate +
          p * payrollTax.medicareRate,
      ) +
      (surtax
        ? additionalMedicareOwed(
            { rate: surtax.rate, threshold: surtax.threshold * fraction },
            pay,
          )
        : 0)
    : 0;
  // Contribution lines inflate with the budget and aren't in a typed figure.
  const typedFigure = [...ctx.budgetOverrideMap.keys()].some((y) => y <= year);
  const contributionLines = typedFigure
    ? 0
    : input.budgetContributionLines *
      ctx.inflation.growth(year - input.asOfDate.getFullYear()) *
      fraction;
  const spending = Math.max(0, budget - contributionLines);
  const shortfall =
    spending -
    (pay + ssIncome - employeeContributions - taxOnIncome - payrollCost);
  const need = args.gapYear ? roundToCents(Math.max(0, shortfall)) : 0;
  const figures = {
    pay,
    ssIncome,
    contributions: employeeContributions,
    taxOnIncome: roundToCents(taxOnIncome + payrollCost),
    spending: roundToCents(spending),
  };

  return {
    year,
    age,
    need,
    figures,
    wages,
    taxOnIncome,
    taxableSsOn,
    tables,
    gapYear: args.gapYear,
    owed: args.owed,
  };
}

export type GapYearNeed = ReturnType<typeof gapYearNeed>;
