/**
 * Shared test fixtures — synthetic input data for calculator validation.
 *
 * These values are representative of a dual-income household and are used
 * to validate calculator outputs against Section 10 test cases.
 */
import type {
  TaxBracketInput,
  DeductionLine,
  ContributionAccountInput,
} from "@/lib/pure/paycheck/paycheck.types";
import type { PaycheckInput } from "@/lib/pure/paycheck/paycheck.types";
import { toTaxableIncomeBrackets } from "@/lib/pure/tax/tax-brackets";

// A single source for the 2026 figures repeated across this
// file's bracket fixtures below, so a January bump is one edit here
// instead of finding every inline copy. (An audit found the standard
// deduction alone hand-copied 35x across 11 test files — this file was
// one of them.) Source: tax-data/us-federal/ (2026, MFJ, ...).
const FIXTURE_STANDARD_DEDUCTION_MFJ_2026 = 32200;
export const FIXTURE_SS_WAGE_BASE_2026 = 184500;

// ── 2026 MFJ Tax Brackets (W-4 2(c) CHECKED) ──
// These are the halved brackets used for paycheck withholding when both spouses work.
// Source: tax-data/us-federal/ tax_brackets (2026, MFJ, true).
export const MFJ_2C_BRACKETS: TaxBracketInput = {
  filingStatus: "MFJ",
  w4Checkbox: true,
  brackets: [
    { min: 0, max: 16100, rate: 0 },
    { min: 16100, max: 28500, rate: 0.1 },
    { min: 28500, max: 66500, rate: 0.12 },
    { min: 66500, max: 121800, rate: 0.22 },
    { min: 121800, max: 217875, rate: 0.24 },
    { min: 217875, max: 272325, rate: 0.32 },
    { min: 272325, max: 400450, rate: 0.35 },
    { min: 400450, max: null, rate: 0.37 },
  ],
  standardDeduction: FIXTURE_STANDARD_DEDUCTION_MFJ_2026,
  w4Adjustment: 0,
  socialSecurityWageBase: FIXTURE_SS_WAGE_BASE_2026,
  socialSecurityRate: 0.062,
  medicareRate: 0.0145,
  medicareAdditionalRate: 0.009,
  medicareAdditionalThreshold: 200000,
};

// ── 2026 MFJ Tax Brackets (NO checkbox) ──
// Standard brackets for annual tax estimation and paycheck withholding.
// Source: tax-data/us-federal/ tax_brackets (2026, MFJ, false). This
// fixture once dropped the 24% bracket entirely and duplicated 0.37 in its
// place (jumped 230700@0.22 -> 422850@0.32) — fixed.
const MFJ_NO_CHECKBOX_BRACKETS: TaxBracketInput = {
  filingStatus: "MFJ",
  w4Checkbox: false,
  brackets: [
    { min: 0, max: 19300, rate: 0 },
    { min: 19300, max: 44100, rate: 0.1 },
    { min: 44100, max: 120100, rate: 0.12 },
    { min: 120100, max: 230700, rate: 0.22 },
    { min: 230700, max: 422850, rate: 0.24 },
    { min: 422850, max: 531750, rate: 0.32 },
    { min: 531750, max: 788000, rate: 0.35 },
    { min: 788000, max: null, rate: 0.37 },
  ],
  standardDeduction: FIXTURE_STANDARD_DEDUCTION_MFJ_2026,
  // Pub 15-T Worksheet 1A line 1g, MFJ standard table:
  // standardDeduction (32200) - this row's first non-zero threshold (19300).
  w4Adjustment: 12900,
  socialSecurityWageBase: FIXTURE_SS_WAGE_BASE_2026,
  socialSecurityRate: 0.062,
  medicareRate: 0.0145,
  medicareAdditionalRate: 0.009,
  medicareAdditionalThreshold: 200000,
};

// ── 2026 MFJ Tax Brackets, real Form 1040 taxable-income space ──
// This is what calculateTax actually needs — MFJ_NO_CHECKBOX_BRACKETS above
// is Pub 15-T withholding-space (for calculatePaycheck); feeding THAT
// directly to calculateTax was a double-deduction bug. Production
// derives this the same way, via buildLiabilityBracketInput ->
// toTaxableIncomeBrackets — this fixture reuses that exact function so it
// can't silently drift from what tax.ts actually receives.
export const MFJ_TAXABLE_INCOME_BRACKETS: TaxBracketInput = {
  ...MFJ_NO_CHECKBOX_BRACKETS,
  brackets: toTaxableIncomeBrackets(MFJ_NO_CHECKBOX_BRACKETS.brackets),
};

// ── Person A's Paycheck Input ──
// Salary: $120,000, Biweekly, 2(c) checked
// Deductions: STD $30 LTD $22 (both pre-tax + FICA-exempt)
// Contributions: Roth 401k 14% (payroll-deducted), Roth IRA $312.50 (NOT payroll), Brokerage $75 (NOT payroll)
const PERSON_A_DEDUCTIONS: DeductionLine[] = [
  { name: "STD", amount: 30.0, taxTreatment: "pre_tax", ficaExempt: true },
  { name: "LTD", amount: 22.0, taxTreatment: "pre_tax", ficaExempt: true },
];

export const PERSON_A_CONTRIBUTIONS: ContributionAccountInput[] = [
  {
    name: "Roth 401k",
    annualContribution: 16800.0, // 120000 * 0.14
    perPeriodContribution: 646.15, // 16800 / 26
    rateOfGross: 0.14,
    taxTreatment: "tax_free",
    isPayrollDeducted: true,
    ficaExemptAnnualCap: null,
    fromBonus: true,
    group: "retirement",
    employerMatch: 4200.0, // 50% match up to 7% = 3.5% of salary
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
  {
    name: "Roth IRA",
    annualContribution: 8125.0, // 312.50 * 26
    perPeriodContribution: 312.5,
    rateOfGross: null,
    taxTreatment: "tax_free",
    isPayrollDeducted: false,
    ficaExemptAnnualCap: null,
    fromBonus: true,
    group: "retirement",
    employerMatch: 0,
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
  {
    name: "LT Brokerage",
    annualContribution: 1950.0, // 75 * 26
    perPeriodContribution: 75,
    rateOfGross: null,
    taxTreatment: "after_tax",
    isPayrollDeducted: false,
    ficaExemptAnnualCap: null,
    fromBonus: true,
    group: "portfolio",
    employerMatch: 0,
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
];

export const PERSON_A_PAYCHECK_INPUT: PaycheckInput = {
  annualSalary: 120000,
  payPeriod: "biweekly",
  payWeek: "even",
  anchorPayDate: new Date("2025-01-03"),
  supplementalTaxRate: 0.22,
  supplementalMandatory: null,
  additionalFedWithholding: 0,
  contributionAccounts: PERSON_A_CONTRIBUTIONS,
  earnings: [],
  deductions: PERSON_A_DEDUCTIONS,
  taxBrackets: MFJ_2C_BRACKETS,
  limits: {},
  bonusPercent: 0.1,
  bonusMultiplier: 1.0,
  bonusOverride: null,
  monthsInBonusYear: 12,
  bonusMonth: null,
  bonusDayOfMonth: null,
  asOfDate: new Date("2025-03-07"),
};

// ── Person B's Paycheck Input ──
// Salary: $110,000, Biweekly, 2(c) checked
// Deductions: Dental $8, Medical $140, Vision $5 (all pre-tax + FICA-exempt)
// Contributions: Trad 401k 16% (payroll), Roth 401k 5% (payroll), HSA $321 (payroll), ESPP 10% (payroll)
//               Roth IRA $312.50 (NOT payroll)
const PERSON_B_DEDUCTIONS: DeductionLine[] = [
  { name: "Dental", amount: 8.0, taxTreatment: "pre_tax", ficaExempt: true },
  { name: "Medical", amount: 140.0, taxTreatment: "pre_tax", ficaExempt: true },
  { name: "Vision", amount: 5.0, taxTreatment: "pre_tax", ficaExempt: true },
];

export const PERSON_B_CONTRIBUTIONS: ContributionAccountInput[] = [
  {
    name: "Traditional 401k",
    annualContribution: 17600.0, // 110000 * 0.16
    perPeriodContribution: 676.92, // 17600 / 26
    rateOfGross: 0.16,
    taxTreatment: "pre_tax",
    isPayrollDeducted: true,
    ficaExemptAnnualCap: null,
    fromBonus: false,
    group: "retirement",
    employerMatch: 5500.0, // 100% match up to 5%
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
  {
    name: "Roth 401k",
    annualContribution: 5500.0, // 110000 * 0.05
    perPeriodContribution: 211.54, // 5500 / 26
    rateOfGross: 0.05,
    taxTreatment: "tax_free",
    isPayrollDeducted: true,
    ficaExemptAnnualCap: null,
    fromBonus: false,
    group: "retirement",
    employerMatch: 0,
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
  {
    name: "HSA",
    annualContribution: 8346.0, // 321 * 26
    perPeriodContribution: 321.0,
    rateOfGross: null,
    taxTreatment: "hsa",
    isPayrollDeducted: true,
    ficaExemptAnnualCap: null, // FICA wages here — these figures predate the FICA-exempt cap (a real payroll HSA is exempt)
    fromBonus: false,
    group: "portfolio",
    employerMatch: 400,
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
  {
    name: "ESPP",
    annualContribution: 11000.0, // 110000 * 0.10
    perPeriodContribution: 423.08, // 11000 / 26
    rateOfGross: 0.1,
    taxTreatment: "after_tax",
    isPayrollDeducted: true,
    ficaExemptAnnualCap: null,
    fromBonus: false,
    group: "portfolio",
    employerMatch: 0,
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
  {
    name: "Roth IRA",
    annualContribution: 8125.0,
    perPeriodContribution: 312.5,
    rateOfGross: null,
    taxTreatment: "tax_free",
    isPayrollDeducted: false,
    ficaExemptAnnualCap: null,
    fromBonus: false,
    group: "retirement",
    employerMatch: 0,
    employerMatchTaxTreatment: "pre_tax",
    employerMatchOnBonus: 0,
  },
];

export const PERSON_B_PAYCHECK_INPUT: PaycheckInput = {
  annualSalary: 110000,
  payPeriod: "biweekly",
  payWeek: "odd",
  anchorPayDate: new Date("2025-01-10"),
  supplementalTaxRate: 0.22,
  supplementalMandatory: null,
  additionalFedWithholding: 0,
  contributionAccounts: PERSON_B_CONTRIBUTIONS,
  earnings: [],
  deductions: PERSON_B_DEDUCTIONS,
  taxBrackets: MFJ_2C_BRACKETS,
  limits: {},
  bonusPercent: 0.15,
  bonusMultiplier: 1.0,
  bonusOverride: null,
  monthsInBonusYear: 12,
  bonusMonth: null,
  bonusDayOfMonth: null,
  asOfDate: new Date("2025-03-07"),
};

export const AS_OF_DATE = new Date("2025-03-07");
