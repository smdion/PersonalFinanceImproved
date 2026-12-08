/** Earners' paychecks for engine fixtures: a gap year's take-home is the paycheck's net. */
import type { ProjectionInput } from "@/lib/pure/engine/types";
import type {
  ContributionAccountInput,
  PaycheckInput,
} from "@/lib/pure/paycheck/paycheck.types";
import { deductionResidual } from "@/lib/pure/engine/deduction-residual";
import { taxTableYears } from "@/lib/pure/engine/bracket-growth";

type PaycheckSource = Pick<
  ProjectionInput,
  | "asOfDate"
  | "currentSalary"
  | "salaryByPerson"
  | "salaryPersonId"
  | "filingStatus"
  | "contributionSpecs"
  | "decumulationDefaults"
>;

/** A fixture's payroll tax: Social Security to its wage base, Medicare, and Additional Medicare
 *  withheld past its threshold. */
export type FixturePayroll = {
  socialSecurityRate: number;
  medicareRate: number;
  socialSecurityWageBase: number;
  additionalMedicare?: { rate: number; threshold: number };
};

/**
 * Each earner's monthly paycheck, withheld on the fixture's own tax table as Pub 15-T reads it
 * (the standard deduction's residual off the top, no tax multiplier; with no table, the flat
 * fallback rate), with
 * `payroll` (none when absent) and the earner's pre-tax and HSA rows. A lone earner then
 * withholds the tax the wages alone owe, while the table isn't grown.
 */
export function fixturePaychecks(
  input: PaycheckSource,
  payroll?: FixturePayroll,
): NonNullable<ProjectionInput["paychecks"]> {
  const rates = input.decumulationDefaults.distributionTaxRates;
  const table = rates.taxBrackets ?? [];
  const brackets =
    table.length > 0
      ? table.map((b, i) => ({
          min: b.threshold,
          max: table[i + 1]?.threshold ?? null,
          rate: b.rate,
        }))
      : [{ min: 0, max: null, rate: rates.traditionalFallbackRate }];
  const w4Adjustment =
    table.length > 0 && rates.standardDeduction != null
      ? deductionResidual(table, rates.standardDeduction)
      : 0;
  const earners: [number, number][] = input.salaryByPerson
    ? Object.entries(input.salaryByPerson).map(([id, pay]) => [Number(id), pay])
    : input.salaryPersonId !== undefined
      ? [[input.salaryPersonId, input.currentSalary]]
      : [];
  const paycheckOf = (personId: number, salary: number): PaycheckInput => ({
    annualSalary: salary,
    payPeriod: "monthly",
    payWeek: "na",
    anchorPayDate: input.asOfDate,
    supplementalTaxRate: 0.22,
    supplementalMandatory: null,
    additionalFedWithholding: 0,
    contributionAccounts: (input.contributionSpecs ?? [])
      .filter(
        (s) =>
          s.personId === personId &&
          (s.taxTreatment === "pre_tax" || s.taxTreatment === "hsa"),
      )
      .map((s): ContributionAccountInput => {
        const percent = s.method === "percent_of_salary";
        const annual = percent
          ? s.value * salary * (s.personPayShare ?? 1)
          : s.baseAnnual;
        return {
          name: s.name,
          annualContribution: annual,
          perPeriodContribution: annual / 12,
          rateOfGross: percent ? s.value : null,
          taxTreatment: s.taxTreatment,
          isPayrollDeducted: true,
          fromBonus: false,
          group: "retirement",
          employerMatch: 0,
          employerMatchOnBonus: 0,
          employerMatchTaxTreatment: "pre_tax",
          ficaExemptAnnualCap: s.taxTreatment === "hsa" ? Infinity : null,
        };
      }),
    deductions: [],
    earnings: [],
    taxBrackets: {
      // The W-4's status: a qualifying surviving spouse withholds as married.
      filingStatus:
        input.filingStatus === "Single" || input.filingStatus === "HOH"
          ? input.filingStatus
          : "MFJ",
      w4Checkbox: false,
      brackets,
      standardDeduction: rates.standardDeduction ?? 0,
      w4Adjustment,
      socialSecurityWageBase: payroll?.socialSecurityWageBase ?? Infinity,
      socialSecurityRate: payroll?.socialSecurityRate ?? 0,
      medicareRate: payroll?.medicareRate ?? 0,
      medicareAdditionalRate: payroll?.additionalMedicare?.rate ?? 0,
      medicareAdditionalThreshold:
        payroll?.additionalMedicare?.threshold ?? Infinity,
    },
    limits: {},
    bonusPercent: 0,
    bonusMultiplier: 1,
    bonusOverride: null,
    monthsInBonusYear: 12,
    bonusMonth: null,
    bonusDayOfMonth: null,
    asOfDate: input.asOfDate,
  });
  // The table is the fixture's brackets, so it grows from their year.
  return {
    taxYear: taxTableYears(rates).brackets,
    byPerson: Object.fromEntries(
      earners.map(([personId, salary]) => [
        personId,
        paycheckOf(personId, salary),
      ]),
    ),
  };
}
