/** A working year's income as later years read it: its W-2 wages. */
import { roundToCents, safeDivide, sumBy } from "../../../utils/math";
import { MONTHS_PER_YEAR } from "../../../constants";
import {
  getAccountTypeConfig,
  isHsaTaxType,
  isPreTaxType,
  type AccountCategory,
} from "@/lib/config/account-types";
import { TAX_TREATMENT_TO_TAX_TYPE } from "@/lib/config/tax-treatment-buckets";
import type { IncomeBesideWages, YearIncome } from "@/lib/pure/tax/year-income";
import type { AccumulationSlot } from "../types/routing";
import type { ProjectionInput } from "../types/projection-result";
import { salaryByPersonOf } from "./salary-by-person";
import { otherWagesOn } from "./other-wages";
import type { PreYearSetup, ProjectionContext } from "./types";

const NOTHING_BESIDE_WAGES: IncomeBesideWages = {
  traditionalDraws: 0,
  rothTaxableGrowth: 0,
  realizedGains: 0,
  socialSecurity: { gross: 0, taxable: 0 },
};

/** The employee money a slot holds that income tax skips: its pre-tax and
 *  HSA parts, each part by its tax type. */
function skippedIn(slot: AccumulationSlot): number {
  const type = getAccountTypeConfig(slot.category);
  if (!type.isPayrollDeductible) return 0;
  const parts: [string, number][] =
    type.balanceStructure === "roth_traditional"
      ? [
          [TAX_TREATMENT_TO_TAX_TYPE.pre_tax, slot.traditionalContrib],
          [TAX_TREATMENT_TO_TAX_TYPE.tax_free, slot.rothContrib],
        ]
      : [[type.taxBucketKey, slot.employeeContrib]];
  return sumBy(
    parts.filter(([taxType]) => isPreTaxType(taxType) || isHsaTaxType(taxType)),
    ([, amount]) => amount,
  );
}

/** The payroll money the slots hold that W-2 wages leave out. */
export function payrollTaxSkipped(slots: readonly AccumulationSlot[]): number {
  return roundToCents(sumBy(slots, skippedIn));
}

/** A working year's full-year W-2 wages: its full-year pay less a full
 *  year's skipped payroll money. A year-0 slot holds `proRate` of a year less
 *  its category's `lateYearCut`, so its skipped share of both is grossed up. */
export function fullYearWages(
  pay: number,
  slots: readonly AccumulationSlot[],
  proRate: number,
  lateYearCut: Readonly<Record<AccountCategory, number>>,
): number {
  const skipped = sumBy(slots, fullYearSkippedIn(proRate, lateYearCut));
  return roundToCents(pay - skipped);
}

/** A slot's skipped payroll money, grossed up to a full year (as `fullYearWages`). */
const fullYearSkippedIn =
  (proRate: number, lateYearCut: Readonly<Record<AccountCategory, number>>) =>
  (slot: AccumulationSlot) => {
    const share = safeDivide(skippedIn(slot), slot.employeeContrib);
    const cut = lateYearCut[slot.category] * share;
    return safeDivide(skippedIn(slot) + cut, proRate);
  };

/** A full year's skipped payroll money by kind: the HSA's, which FICA wages leave out
 *  too, and the rest, pre-tax (as `fullYearWages`). */
export function fullYearSkipped(
  slots: readonly AccumulationSlot[],
  proRate: number,
  lateYearCut: Readonly<Record<AccountCategory, number>>,
): { preTax: number; hsa: number } {
  const of = fullYearSkippedIn(proRate, lateYearCut);
  const hsaSlots = slots.filter((s) =>
    isHsaTaxType(getAccountTypeConfig(s.category).taxBucketKey),
  );
  const hsa = sumBy(hsaSlots, of);
  return { preTax: sumBy(slots, of) - hsa, hsa };
}

/** Of the `planStart` months before the plan, those an earner worked: all of them, or those from
 *  their first day at work when it falls in year 0, `idle` months in (`firstYearJobStarts`). */
export const monthsBeforePlan = (
  planStart: number,
  idle: number | undefined,
) => (idle === undefined ? planStart : Math.max(0, planStart - idle));

/** An earner's part of a year's wages: their `pay` in it, the `months` that pay covers, and the
 *  months of the tax year they `worked`. */
export type EarnerMonths = { pay: number; months: number; worked: number };

/** Year 0's `wages` as its whole tax year: each earner's part (by `pay`) runs at the rate of the
 *  months it covers over the months of the year they worked. The one rule a split year 0's work
 *  months and a working year 0 both read. */
export function taxYearWages(
  wages: number,
  earners: readonly EarnerMonths[],
): number {
  const paid = sumBy(earners, (e) => e.pay);
  const worked = sumBy(earners, (e) =>
    safeDivide(e.pay * e.worked, e.months, 0),
  );
  return roundToCents(safeDivide(wages * worked, paid, wages));
}

/** A working year's full-year `wages` as its whole tax year (`taxYearWages`): each earner worked
 *  the plan's months left (`share` of the year) and the months before the plan, so an earner
 *  whose work started in year 0 counts from that start (`firstYearJobStarts`). */
export function workedYearWages(
  input: Pick<ProjectionInput, "firstYearJobStarts">,
  wages: number,
  share: number,
  pay: Readonly<Record<number, number>> | undefined,
): number {
  const starts = input.firstYearJobStarts;
  const started = Object.keys(pay ?? {}).some((id) => id in (starts ?? {}));
  if (!pay || !started || share >= 1) return wages;
  const left = Math.round(MONTHS_PER_YEAR * share);
  const planStart = MONTHS_PER_YEAR - left;
  const earners = Object.entries(pay).map(([id, own]) => ({
    pay: own,
    months: MONTHS_PER_YEAR,
    worked: left + monthsBeforePlan(planStart, starts?.[Number(id)]),
  }));
  return taxYearWages(wages, earners);
}

/** A working year's wages as its whole tax year (`workedYearWages` of `fullYearWages`), from its
 *  salary and its followed jobs' other pay (`otherWagesOn`), what its slots save and its
 *  `wagesBeforePlan` (`before`): what its record writes and its draw's tax stacks on. */
export function workingYearWages(
  ctx: Pick<ProjectionContext, "input" | "hasPerPersonSalary">,
  setup: YearZeroSetup,
  saved: {
    slots: readonly AccumulationSlot[];
    proRate: number;
    lateYearCut: Readonly<Record<AccountCategory, number>>;
  },
  before: number,
): number {
  const { slots, proRate, lateYearCut } = saved;
  const salary = setup.effectiveSalary;
  const salaries = salaryByPersonOf(ctx, salary, setup.effectiveSalaryByPerson);
  const other = otherWagesOn(ctx.input, salaries);
  const worked = workedYearWages(
    ctx.input,
    fullYearWages(salary + other.total, slots, proRate, lateYearCut),
    proRate,
    other.withOther,
  );
  return roundToCents(worked + before);
}

type YearZeroSetup = Pick<
  PreYearSetup,
  | "year"
  | "planShare"
  | "workMonths"
  | "effectiveSalary"
  | "effectiveSalaryByPerson"
>;

/** Year 0's wages before the plan that no pay in the plan carries: each earner with 0 work months
 *  at their salary and other pay for the months before the plan they worked (gross), and the
 *  federal wages of jobs that ended before the plan (`firstYearWagesBefore`). 0 after year 0. */
export function wagesBeforePlan(
  ctx: Pick<ProjectionContext, "input" | "hasPerPersonSalary">,
  setup: YearZeroSetup,
): number {
  const { input } = ctx;
  if (setup.year !== input.asOfDate.getFullYear()) return 0;
  const ended = sumBy(
    Object.values(input.firstYearWagesBefore ?? {}),
    (w) => w,
  );
  const planStart = Math.round(MONTHS_PER_YEAR * (1 - setup.planShare));
  const salaries = otherWagesOn(
    input,
    salaryByPersonOf(ctx, setup.effectiveSalary, setup.effectiveSalaryByPerson),
  ).withOther;
  const starts = input.firstYearJobStarts ?? {};
  const unpaid = sumBy(Object.entries(salaries ?? {}), ([id, salary]) =>
    setup.workMonths?.[Number(id)] === 0
      ? (salary * monthsBeforePlan(planStart, starts[Number(id)])) /
        MONTHS_PER_YEAR
      : 0,
  );
  return roundToCents(ended + unpaid);
}

/** A working year's income: its wages and, in a gap year, the draw's
 *  streams and the year's Social Security. */
export function workingYearIncome(
  wages: number,
  besideWages: IncomeBesideWages = NOTHING_BESIDE_WAGES,
): YearIncome {
  return { wages, rothConversions: 0, ...besideWages };
}
