/** What a gap year's pay leaves short of spending: each paycheck's take-home, Social Security, contributions and tax. */
import { roundToCents, safeDivide, sumBy } from "../../utils/math";
import { paycheckAtPay, yearTakeHome } from "../paycheck/year-take-home";
import { socialSecurityForYear } from "./social-security-income";
import { yearTaxRates } from "./bracket-growth";
import { computeTaxableSS } from "./tax-estimation";
import { taxAloneOn } from "./projection-year-handlers/work-pay";
import { oneTimeExpenseOf } from "./one-time-expenses";
import { startingSalaryOf } from "./projection-year-handlers/other-wages";
import type {
  PreYearSetup,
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
    /** A whole year's pay, by person (`salaryPersonId`'s with one salary for the household). */
    payByPerson: ReadonlyMap<number | undefined, number>;
    /** The year's budget, scaled to `fraction`. */
    budget: number;
    /** Where the year's spending comes from (`spendingSourceOf`). */
    spendingSource: PreYearSetup["source"]["spendingSource"];
    /** The employee's contributions. */
    employeeContributions: number;
    /** The year's W-2 wages as its whole tax year, as its record reads them (`workingYearWages`). */
    yearWages: number;
    /** A whole year of the payroll money W-2 wages leave out, by kind (`fullYearSkipped`): what the paychecks save. */
    saving: { preTax: number; hsa: number };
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
  const { employeeContributions } = args;
  const pay = sumBy([...payByPerson.values()], (p) => p) * fraction;
  const { decumulationDefaults, filingStatus } = input;
  const taxRates = yearTaxRates(
    decumulationDefaults.distributionTaxRates,
    year,
  );

  const { ssIncome } = socialSecurityForYear(
    input,
    year,
    ctx.inflation.growth(year - input.asOfDate.getFullYear()),
    { spendingShare: fraction, planShare: fraction },
  );
  const wages = Math.max(0, args.yearWages);
  const taxableSsOn = (otherIncome: number) =>
    filingStatus ? computeTaxableSS(ssIncome, otherIncome, filingStatus) : 0;
  // The tax owed on the pay with its taxable Social Security, as a retirement year's work months
  // are priced: the draw's tax is stacked on it (`taxAlone`).
  const taxOn = (income: number) =>
    taxAloneOn(ctx, args.balances, { taxRates, tables }, income);
  const taxOnIncome = taxOn(wages + taxableSsOn(wages));
  // The paychecks withheld the wages' tax; Social Security's own is stacked on the wages.
  // Only a gap year brings its paychecks home: any other year's pay covers its spending.
  const ssTax = args.gapYear ? taxOnIncome - taxOn(wages) : 0;
  const { takeHome, withheld, deductions, warnings } = args.gapYear
    ? paycheckTakeHome(ctx, year, payByPerson, args.saving)
    : { takeHome: 0, withheld: 0, deductions: 0, warnings: [] };
  const brought = takeHome * fraction;
  // Contribution lines inflate with the budget; a typed or carried figure has none.
  const contributionLines =
    args.spendingSource === "budget"
      ? input.budgetContributionLines *
        ctx.inflation.growth(year - input.asOfDate.getFullYear()) *
        fraction
      : 0;
  const spending = Math.max(0, budget - contributionLines);
  const shortfall =
    spending - (brought + ssIncome - employeeContributions - ssTax);
  const need = args.gapYear ? roundToCents(Math.max(0, shortfall)) : 0;
  const figures = {
    pay,
    ssIncome,
    contributions: employeeContributions,
    // The paychecks' withholding and payroll tax, and Social Security's own tax.
    taxOnIncome: roundToCents(withheld * fraction + ssTax),
    // What else the paychecks keep: their deductions, less their other pay.
    paycheckDeductions: roundToCents(deductions * fraction),
    spending: roundToCents(spending),
  };

  return {
    year,
    age,
    need,
    /** The year's one-time expenses: drawn beside `need`, never part of it, so the gap year's
     *  Portfolio saving (sized on `need`) never gives way to them. */
    expense: oneTimeExpenseOf(input, year),
    figures,
    warnings,
    wages,
    taxOnIncome,
    taxableSsOn,
    taxRates,
    tables,
    gapYear: args.gapYear,
    owed: args.owed,
  };
}

/** A whole year of each paid person's paycheck at the year's pay, before contributions. A person
 *  paid with no paycheck brings home $0, named in a warning. */
function paycheckTakeHome(
  ctx: ProjectionContext,
  year: number,
  payByPerson: ReadonlyMap<number | undefined, number>,
  /** A whole year's pre-tax and HSA payroll money. */
  saving: { preTax: number; hsa: number },
) {
  const { input } = ctx;
  const warnings: string[] = [];
  // The paychecks' tables and limits each grow from their own year, as each return table does.
  const limitsYear = input.paychecks?.taxYear;
  const growth = {
    table: ctx.inflation.growthSinceVintage(
      year,
      input.paychecks?.withholdingYear ?? limitsYear,
    ),
    limits: ctx.inflation.growthSinceVintage(year, limitsYear),
  };
  const paid = [...payByPerson].flatMap(([personId, pay]) => {
    if (pay <= 0) return [];
    const paycheck =
      personId === undefined ? undefined : input.paychecks?.byPerson[personId];
    // Today's pay: the paycheck's year is scaled by the year's pay over it.
    const today =
      personId === undefined ? undefined : startingSalaryOf(input, personId);
    if (paycheck && today !== undefined && today > 0)
      return [{ paycheck, pay, scale: pay / today }];
    // One salary for the household names no one.
    const name =
      personId === undefined ? undefined : ctx.personNameOf(personId);
    const whose = name ? `${name}'s pay` : "Pay";
    warnings.push(
      `${year}: ${whose} has no paycheck to figure its take-home from, so it counts as $0 brought home. Its W-4 status has no withholding table, or there is no pay today. Complete its Salary Profile entry on the Paycheck page.`,
    );
    return [];
  });
  // The year's saving, shared by each paycheck's part of the pay.
  const total = sumBy(paid, (p) => p.pay);
  const years = paid.map(({ paycheck, pay, scale }) => {
    const share = safeDivide(pay, total, 0);
    return yearTakeHome(
      paycheckAtPay(
        paycheck,
        scale,
        { preTax: saving.preTax * share, hsa: saving.hsa * share },
        growth,
      ),
    );
  });
  return {
    takeHome: sumBy(years, (y) => y.takeHome),
    withheld: sumBy(years, (y) => y.withheld),
    deductions: sumBy(years, (y) => y.deductions),
    warnings,
  };
}

export type GapYearNeed = ReturnType<typeof gapYearNeed>;
