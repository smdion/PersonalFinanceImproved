/**
 * Answer key, a gap year's take-home (decision D7, UD-11): the earner's
 * paycheck net, from the Paycheck page's own calculation at the year's
 * pay, its withholding table grown as the year's return tables are
 * (owner Q-D7-INDEX); the draw's tax stacked on the wages. Worked by
 * hand from the paycheck
 * below, never read from `src/`. Invented household only.
 *
 * MFJ, Ann and Bo born 1966 (60 in 2026: past 59½, under 65). As of
 * 2026-01-01, so year 0 is a whole year. Ann retires before 2026; Bo works
 * to 2035 at 60,000 with 3% raises, paid monthly, with a 200 pre-tax
 * health premium a check (Section 125: out of federal and FICA wages) and
 * no saving. Spending 100,000, 3% inflation. No Social Security.
 *
 * Bo's withholding table (annual, Pub 15-T's form): 0% to 10,000, 10%
 * above, no line 1g adjustment. FICA 6.2% and 1.45%; his pay is under
 * the Additional Medicare threshold.
 *
 * 2026, a check: gross 5,000; federal wages 4,800, × 12 = 57,600; tax
 * (57,600 − 10,000) × 10% = 4,760 a year, 396.666… a check; FICA wages
 * 4,800: Social Security 297.60, Medicare 69.60. Net 5,000 − 200 −
 * 396.666… − 297.60 − 69.60 = 4,036.133…, 4,036.13 to the cent; the
 * year 12 × 4,036.13 = 48,433.56. Need 100,000 − 48,433.56 = 51,566.44.
 *
 * 2027, pay 61,800, a check 5,150: federal wages 4,950, × 12 = 59,400; on
 * the table grown 3%, (59,400 − 10,300) × 10% = 4,910, 409.166… a check;
 * Social Security 306.90, Medicare 71.775. Net 5,150 − 200 − 409.166… −
 * 306.90 − 71.775 = 4,162.158…, 4,162.16; the year 49,945.92. Spending
 * 103,000; need 103,000 − 49,945.92 = 53,054.08.
 */
import { assert, describe, expect, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import { calculateProjection } from "@/lib/pure/engine";
import type { PaycheckInput } from "@/lib/pure/paycheck/paycheck.types";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { acct, household } from "../fixtures/two-person-household";
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";

const START = new Date("2026-01-01");

/** Bo's paycheck, as the Paycheck page builds it. */
const BO_PAYCHECK: PaycheckInput = {
  annualSalary: 60_000,
  payPeriod: "monthly",
  payWeek: "na",
  anchorPayDate: new Date("2026-01-30"),
  supplementalTaxRate: 0.22,
  supplementalMandatory: null,
  additionalFedWithholding: 0,
  contributionAccounts: [],
  deductions: [
    { name: "Health", amount: 200, taxTreatment: "pre_tax", ficaExempt: true },
  ],
  earnings: [],
  taxBrackets: {
    filingStatus: "MFJ",
    w4Checkbox: false,
    brackets: [
      { min: 0, max: 10_000, rate: 0 },
      { min: 10_000, max: null, rate: 0.1 },
    ],
    standardDeduction: 0,
    w4Adjustment: 0,
    socialSecurityWageBase: 184_500,
    socialSecurityRate: 0.062,
    medicareRate: 0.0145,
    medicareAdditionalRate: 0.009,
    medicareAdditionalThreshold: 200_000,
  },
  limits: {},
  bonusPercent: 0,
  bonusMultiplier: 1,
  bonusOverride: null,
  monthsInBonusYear: 12,
  bonusMonth: null,
  bonusDayOfMonth: null,
  asOfDate: START,
};

const people = [1, 2].map((personId) => ({
  personId,
  personName: personId === 1 ? "Ann" : "Bo",
  birthYear: 1966,
  startAge: 70,
  annualAmount: 0,
}));

/** The household's return table: 10% from 10,000, 30% from 100,000, no
 *  standard deduction. */
const returnTable = [
  { threshold: 0, baseWithholding: 0, rate: 0 },
  { threshold: 10_000, baseWithholding: 0, rate: 0.1 },
  { threshold: 100_000, baseWithholding: 9_000, rate: 0.3 },
];

/** Year `year`'s row, the household drawing from `account`. */
function gapYear(
  year: number,
  account: IndividualAccountInput = acct(
    "Bo Brokerage",
    "brokerage",
    1_000_000,
    2,
    "afterTax",
  ),
  byPerson: Record<number, PaycheckInput> = { 2: BO_PAYCHECK },
  /** The paycheck tables' year: 2026's, as the return tables'. */
  taxYear: number | undefined = 2026,
  /** The withholding tables' year when earlier than the limits'. */
  withholdingYear?: number,
) {
  const rates = household([]).decumulationDefaults.distributionTaxRates;
  const input = household(
    [account],
    {
      asOfDate: START,
      currentAge: 60,
      birthYear: 1966,
      perPersonBirthYears: [1966, 1966],
      socialSecurityEntries: people,
      retirementYear: 2036,
      retirementYearByPerson: { 1: 2026, 2: 2036 },
      projectionEndYear: 2036,
      salaryByPerson: { 1: 50_000, 2: 60_000 },
      currentSalary: 110_000,
      salaryGrowthRate: 0.03,
      annualExpenses: 100_000,
      decumulationAnnualExpenses: 100_000,
      inflationRate: 0.03,
      paychecks: { taxYear, withholdingYear, byPerson },
    },
    {
      distributionTaxRates: {
        ...rates,
        taxBrackets: returnTable,
        standardDeduction: undefined,
        // Tax tables of 2026, grown with inflation from there.
        taxDataYear: 2026,
      },
    },
  );
  const row = calculateProjection(input).projectionByYear.find(
    (r) => r.year === year,
  );
  assert(row?.phase === "accumulation" && row.gapDraw, `${year} is a gap year`);
  return row;
}

/** Year `year`'s gap draw (see `gapYear`). */
const gapDraw = (...args: Parameters<typeof gapYear>) =>
  gapYear(...args).gapDraw!;

describe("answer key: a gap year's take-home is the paycheck's net (decision D7)", () => {
  it("engine/D7-year0 [ENG-15] 2026 brings home 12 checks of 4,036.13: the need is 51,566.44", () => {
    // Withheld a check: 396.67 + 297.60 + 69.60 = 763.87, the year
    // 9,166.44 of tax; the premium's 2,400 is the paycheck's deduction.
    const gap = gapDraw(2026);
    cents(
      {
        need: gap.need,
        taxOnIncome: gap.taxOnIncome,
        paycheckDeductions: gap.paycheckDeductions,
      },
      { need: 51_566.44, taxOnIncome: 9_166.44, paycheckDeductions: 2_400 },
    );
  });

  it("engine/D7-later [ENG-15] 2027 at 61,800 on the grown table: 12 checks of 4,162.16, the need 53,054.08", () => {
    cents({ need: gapDraw(2027).need }, { need: 53_054.08 });
  });

  it("engine/D7-indexed [ENG-15] 2035's withholding grows with the year's tax tables: 12 checks of 5,316.44, the need 66,680.04", () => {
    // Nine years of 3%: g = 1.03^9 = 1.3047732. Pay 60,000g, a check
    // 6,523.87; federal wages 6,323.87 × 12 = 75,886.44; the table's
    // 10,000 grown to 13,047.73, as the return's: tax 6,283.87 a year,
    // 523.66 a check; Social Security 392.08, Medicare 91.70. Net
    // 5,316.44, the year 63,797.28. Spending 100,000g = 130,477.32; need
    // 66,680.04 (on today's table it would be 66,984.84).
    cents({ need: gapDraw(2035).need }, { need: 66_680.04 });
  });

  it("engine/D7-own-year [ENG-15] a 2027 paycheck table grows from 2027, not the return tables' 2026: the need 66,718.08", () => {
    // 1.03^8 = 1.2667701: the 10,000 grown to 12,667.70; tax (75,886.44 −
    // 12,667.70) × 10% / 12 = 526.82 a check; net 5,313.27, the year
    // 63,759.24; need 130,477.32 − 63,759.24 = 66,718.08.
    const account = acct("Bo Brokerage", "brokerage", 1_000_000, 2, "afterTax");
    const gap = gapDraw(2035, account, { 2: BO_PAYCHECK }, 2027);
    cents({ need: gap.need }, { need: 66_718.08 });
  });

  it("engine/D7-table-year [ENG-15] 2027 limits with 2026's withholding tables: the table grows from 2026, the need 66,680.04", () => {
    // 2027's tables aren't stored, so the paycheck reads 2026's: the
    // 10,000 grows 1.03^9 to 13,047.73, as engine/D7-indexed (66,680.04).
    // Bo's pay never reaches the wage base and the table takes no standard
    // deduction, so the limits' year moves nothing here.
    const account = acct("Bo Brokerage", "brokerage", 1_000_000, 2, "afterTax");
    const gap = gapDraw(2035, account, { 2: BO_PAYCHECK }, 2027, 2026);
    cents({ need: gap.need }, { need: 66_680.04 });
  });

  it("engine/D7-stacked [ENG-15] the draw's tax stacks on 60,000 of wages: 62,237.77 drawn, 10,671.33 of tax", () => {
    // Wages 60,000 owe 5,000 alone. A draw D above 40,000 reaches the 30%
    // band: its tax is 9,000 + 0.3 × (D − 40,000) − 5,000. D less its tax
    // is the need: 0.7 × D + 8,000 = 51,566.44, D = 62,237.7714.
    const gap = gapDraw(2026, acct("Bo IRA", "ira", 1_000_000, 2, "preTax"));
    cents(
      { withdrawal: gap.withdrawal, taxCost: gap.taxCost },
      { withdrawal: 62_237.77, taxCost: 10_671.33 },
      0.02,
    );
  });

  it("engine/D7-absent [ENG-15] Bo paid with no paycheck brings home $0, named: the need is the whole 100,000", () => {
    const row = gapYear(2026, undefined, {});
    cents({ need: row.gapDraw!.need }, { need: 100_000 });
    // The warning names whose pay it is.
    const named = row.warnings.filter((w) => w.includes("Bo's pay has no"));
    expect(named.length).toBeGreaterThan(0);
  });
});

describe("answer key: a cut gap year 0's paychecks save what the cut slots hold", () => {
  // As of July 10, year 0 has 6 months left (proRate 0.5). Bo is paid on the
  // 5th, so July's check is paid: 5 of 12 checks are left. He saves 12,000 a
  // year pre-tax into a Portfolio 401(k), 1,000 a check: the plan's checks
  // hold 5,000, and the part's cut is 12,000 × 0.5 − 5,000 = 1,000. Bo's
  // paycheck as above, no health premium. Spending 42,110 × 0.5 = 21,055.
  // Sized first: the checks save (5,000 + 1,000) ÷ 0.5 = 12,000 a year;
  // federal wages 48,000, tax (48,000 − 10,000) × 10% / 12 = 316.67 a
  // check; net 5,000 − 1,000 − 316.67 − 310 − 72.50 = 3,300.83, take-home
  // 4,300.83 a check, 51,609.96 a year, 25,804.98 in the plan. Need 21,055 −
  // (25,804.98 − 5,000) = 250.02, so the Portfolio saving keeps
  // (5,000 − 250.02) ÷ 5,000 = 0.949996 of itself: 4,749.98 held, cut
  // 949.996. The checks then save (4,749.98 + 949.996) ÷ 0.5 = 11,399.952,
  // 950.00 a check: tax (48,600.05 − 10,000) × 10% / 12 = 321.67; take-home
  // 5,000 − 321.67 − 382.50 = 4,295.83, the year 51,549.96, 25,774.98 in
  // the plan. Need 21,055 − (25,774.98 − 4,749.98) = 30.00, under the $50
  // floor: no draw, need 0. Withheld (321.67 + 382.50) × 12 × 0.5 = 4,225.02.
  // The first sizing's cut (1,000) on the cut slot would save 11,499.96 and
  // withhold 4,219.98.
  it("engine/D7-cut-saving [ENG-15] the cut year's checks save 11,399.95: 4,225.02 withheld", () => {
    const portfolio401k = {
      ...acct("Bo Portfolio 401k", "401k", 0, 2),
      parentCategory: "Portfolio",
    };
    const rates = household([]).decumulationDefaults.distributionTaxRates;
    const input = household(
      [acct("Bo Brokerage", "brokerage", 1_000_000, 2, "afterTax")],
      {
        asOfDate: new Date(2026, 6, 10),
        currentAge: 60,
        birthYear: 1966,
        perPersonBirthYears: [1966, 1966],
        socialSecurityEntries: people,
        retirementYear: 2036,
        retirementYearByPerson: { 1: 2026, 2: 2036 },
        projectionEndYear: 2030,
        salaryByPerson: { 1: 50_000, 2: 60_000 },
        currentSalary: 110_000,
        annualExpenses: 42_110,
        decumulationAnnualExpenses: 42_110,
        paychecks: {
          taxYear: 2026,
          byPerson: {
            2: {
              ...BO_PAYCHECK,
              deductions: [],
              anchorPayDate: new Date("2026-01-05"),
            },
          },
        },
        contributionSpecs: [
          {
            category: "401k",
            name: "Bo Portfolio 401k",
            method: "fixed_annual",
            value: 12_000,
            salaryFraction: 0,
            baseAnnual: 12_000,
            taxTreatment: "pre_tax",
            personId: 2,
            ownerName: "Bo",
            allocationPriority: 0,
            parentCategory: "Portfolio",
            contributionScaling: "fixed_amount",
            // The checks left, as the payload gives them: 12,000 less 7 checks paid.
            partYear: {
              2026: { share: 5 / 12, paid: 7 / 12, left: 5_000, over: 0 },
            },
            contributionAccountId: 1,
            account: paysInto(withAccountId(portfolio401k)),
          },
        ],
      },
      {
        distributionTaxRates: {
          ...rates,
          taxBrackets: returnTable,
          standardDeduction: undefined,
          taxDataYear: 2026,
        },
      },
    );
    const row = calculateProjection(input).projectionByYear.find(
      (r) => r.year === 2026,
    );
    assert(row?.phase === "accumulation" && row.gapDraw, "2026 is a gap year");
    const { need, contributions, taxOnIncome } = row.gapDraw;
    cents(
      { need, contributions, taxOnIncome },
      { need: 0, contributions: 4_749.98, taxOnIncome: 4_225.02 },
    );
  });
});
