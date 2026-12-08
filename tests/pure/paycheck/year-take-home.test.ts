/** A year of one paycheck at a year's pay: the gap year's take-home (worked by hand). */
import { describe, expect, it } from "vitest";
import {
  paycheckAtPay,
  yearTakeHome,
} from "@/lib/pure/paycheck/year-take-home";
import type {
  ContributionAccountInput,
  PaycheckInput,
} from "@/lib/pure/paycheck/paycheck.types";

const row = (
  name: string,
  annual: number,
  taxTreatment: ContributionAccountInput["taxTreatment"],
  rateOfGross: number | null = null,
): ContributionAccountInput => ({
  name,
  annualContribution: annual,
  perPeriodContribution: annual / 12,
  rateOfGross,
  taxTreatment,
  isPayrollDeducted: true,
  fromBonus: rateOfGross !== null,
  group: "retirement",
  employerMatch: 0,
  employerMatchOnBonus: 0,
  employerMatchTaxTreatment: "pre_tax",
  ficaExemptAnnualCap: null,
});

/** 60,000 a year, monthly; 10% above 10,000; no FICA. */
const paycheck = (
  rows: ContributionAccountInput[],
  bonusPercent = 0,
): PaycheckInput => ({
  annualSalary: 60_000,
  payPeriod: "monthly",
  payWeek: "na",
  anchorPayDate: new Date("2026-01-30"),
  supplementalTaxRate: 0.22,
  supplementalMandatory: null,
  additionalFedWithholding: 0,
  contributionAccounts: rows,
  deductions: [],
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
    socialSecurityRate: 0,
    medicareRate: 0,
    medicareAdditionalRate: 0,
    medicareAdditionalThreshold: 200_000,
  },
  limits: {},
  bonusPercent,
  bonusMultiplier: 1,
  bonusOverride: null,
  monthsInBonusYear: 12,
  bonusMonth: null,
  bonusDayOfMonth: null,
  asOfDate: new Date("2026-01-01"),
});

/** No growth: the table as it is. */
const SAME_TABLE = { table: 1, limits: 1 };

describe("a year of a paycheck's take-home", () => {
  it("grows its withholding table's dollar amounts from the table's year and its limits from theirs, its rates and Additional Medicare's threshold kept", () => {
    // Table × 1.1: 10,000 → 11,000; 1g 500 → 550. Limits × 1.2: deduction
    // 1,000 → 1,200; wage base 184,500 → 221,400.
    const base = paycheck([]);
    const table = {
      ...base.taxBrackets,
      w4Adjustment: 500,
      standardDeduction: 1_000,
    };
    const grown = paycheckAtPay(
      { ...base, taxBrackets: table },
      1,
      { preTax: 0, hsa: 0 },
      { table: 1.1, limits: 1.2 },
    ).taxBrackets;
    expect(grown.brackets[1]!.min).toBeCloseTo(11_000, 6);
    expect(grown.brackets[0]!.max).toBeCloseTo(11_000, 6);
    expect(grown.brackets[1]!.max).toBeNull();
    expect(grown.brackets[1]!.rate).toBe(0.1);
    expect(grown.w4Adjustment).toBeCloseTo(550, 6);
    expect(grown.standardDeduction).toBeCloseTo(1_200, 6);
    expect(grown.socialSecurityWageBase).toBeCloseTo(221_400, 6);
    expect(grown.medicareAdditionalThreshold).toBe(200_000);
  });

  it("grows its other pay with its pay: 100 a check at 1.5 × pay is 150", () => {
    // A taxable cash stipend of 100 a check on 60,000 a year, at 1.5 × pay:
    // the year of 90,000 with 150 a check. Withheld (7,650 × 12 − 10,000) ×
    // 10% / 12 = 681.666…; net 7,650 − 681.67 = 6,968.33; 12 × = 83,619.96.
    const stipend = {
      name: "Stipend",
      amount: 100,
      isCash: true,
      federalTaxable: true,
      ficaTaxable: true,
    };
    const atPay = paycheckAtPay(
      { ...paycheck([]), earnings: [stipend] },
      1.5,
      { preTax: 0, hsa: 0 },
      SAME_TABLE,
    );
    expect(atPay.earnings).toEqual([{ ...stipend, amount: 150 }]);
    expect(yearTakeHome(atPay).takeHome).toBeCloseTo(83_619.96, 2);
  });

  it("adds its contributions back, check by check to the cent", () => {
    // No rows: withheld 416.666… a check, net 4,583.33, the year 54,999.96.
    // 500 pre-tax and 100 Roth a check: withheld (4,500 × 12 − 10,000) ×
    // 10% / 12 = 366.666…, net 4,033.33, plus 600 back: 12 × 4,633.33 =
    // 55,599.96.
    const rows = [
      row("401k", 6_000, "pre_tax"),
      row("Roth", 1_200, "tax_free"),
    ];
    expect(yearTakeHome(paycheck([])).takeHome).toBeCloseTo(54_999.96, 2);
    expect(yearTakeHome(paycheck(rows)).takeHome).toBeCloseTo(55_599.96, 2);
    // Withheld 12 × 366.67 to the cent: 4,400.04.
    expect(yearTakeHome(paycheck(rows)).withheld).toBeCloseTo(4_400.04, 2);
  });

  it("at another pay, it saves the year's own pre-tax money in place of its rows: 3,000 on 61,800", () => {
    // Pay 61,800, a check 5,150, pre-tax 250: withheld (4,900 × 12 −
    // 10,000) × 10% / 12 = 406.666…; net 5,150 − 250 − 406.666… =
    // 4,493.33, plus 250 back: 12 × 4,743.33 = 56,919.96. Its own rows
    // (the 6,000 pre-tax, the Roth) are gone.
    const rows = [
      row("401k", 6_000, "pre_tax"),
      row("Roth", 1_200, "tax_free"),
    ];
    const atPay = paycheckAtPay(
      paycheck(rows),
      1.03,
      { preTax: 3_000, hsa: 0 },
      SAME_TABLE,
    );
    const saved = atPay.contributionAccounts.map((a) => a.annualContribution);
    expect(saved).toEqual([3_000, 0]);
    expect(yearTakeHome(atPay).takeHome).toBeCloseTo(56_919.96, 2);
  });

  it("a Roth-only paycheck with a bonus-check row: the year's 6,000 pre-tax sets withholding, and the bonus check takes nothing", () => {
    // A 10% bonus, 6,000, withheld at 22%: 1,320, net 4,680. Regular
    // checks save the year's 6,000 pre-tax, 500 each: withheld 366.666…,
    // net 4,133.33, plus 500 back: 12 × 4,633.33 = 55,599.96. The year
    // 60,279.96. The bonus check's own 10% row would save 600 more pre-tax.
    const rows = [
      row("Roth", 1_200, "tax_free"),
      row("401k", 0, "pre_tax", 0.1),
    ];
    const atPay = paycheckAtPay(
      paycheck(rows, 0.1),
      1,
      { preTax: 6_000, hsa: 0 },
      SAME_TABLE,
    );
    expect(yearTakeHome(atPay).takeHome).toBeCloseTo(60_279.96, 2);
  });
});
