/** A split retirement year's work months: their pay, its wages and the tax the wages owe alone. */
import { roundToCents, sumBy } from "../../../utils/math";
import { MONTHS_PER_YEAR } from "../../../constants";
import { computeTaxFromSlots } from "../tax-estimation";
import { NO_INCOME_BESIDE, type IncomeBeside } from "../draw-cost";
import {
  monthsBeforePlan,
  payrollTaxSkipped,
  taxYearWages,
  wagesBeforePlan,
} from "./working-year-wages";
import { otherWagesOn } from "./other-wages";
import type {
  EngineDecumulationYear,
  ProjectionInput,
} from "../types/projection-result";
import type { AccumulationSlot } from "../types/routing";
import type { distributeYearContributions } from "./contribution-credits";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** What the work months save: their slots (whose pre-tax money the wages leave out) and what
 *  each part was credited, as a working year's records hold it; no credits with no work months. */
export type WorkMonthsSaving = {
  slots: AccumulationSlot[];
  credits?: ReturnType<typeof distributeYearContributions>;
};

/** The work months' pay (`gross`), not drawn for spending: the year's spending is its retired
 *  months'. Its tax year's wages sit under the year's draw; `onRow` is what the row reports of the
 *  months. */
export type WorkPay = IncomeBeside & {
  gross: number;
  onRow: Pick<
    EngineDecumulationYear,
    "workShare" | "workPay" | "workContributions" | "payLeftOut"
  >;
};

/** The employee's and employer's totals of what the parts were credited. */
function creditedTotals(
  credits: NonNullable<WorkMonthsSaving["credits"]>,
): NonNullable<EngineDecumulationYear["workContributions"]> {
  const total = (map: Map<string, number>) =>
    roundToCents(sumBy([...map.values()], (amount) => amount));
  return {
    employee: total(credits.indContributions),
    employer: total(credits.indMatch),
  };
}

/** A retirement year's work months (UD-02) are paid each earner's share of their salary; wages are
 *  that pay and its other pay (`otherWagesOn`) less its pre-tax and HSA payroll money (W-2), plus
 *  year 0's `wagesBeforePlan`. Their own tax is the year's brackets and deduction on them alone. */
export function yearWorkPay(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: Pick<DecumulationYear, "setup" | "taxRates" | "tables">,
  saving: WorkMonthsSaving,
): WorkPay {
  const { workShare } = thisYear.setup;
  const share = workShare > 0 ? { workShare } : {};
  const pay = workMonthsPay(ctx, thisYear.setup);
  const gross = roundToCents(pay.total);
  const before = wagesBeforePlan(ctx, thisYear.setup);
  if (gross <= 0) {
    const onRow = payLeftOut(ctx.input, thisYear.setup)
      ? { ...share, payLeftOut: true as const }
      : share;
    if (before <= 0) return { ...NO_INCOME_BESIDE, gross: 0, onRow };
    const taxAlone = taxAloneOn(ctx, state.balances, thisYear, before);
    return { gross: 0, wages: before, portfolioRmd: 0, taxAlone, onRow };
  }
  const pretaxSaved = payrollTaxSkipped(saving.slots);
  const other = otherWagesOn(ctx.input, payByPerson(ctx.input, pay));
  const monthsWages = roundToCents(gross + other.total - pretaxSaved);
  const earned = {
    total: gross + other.total,
    ...(pay.byPerson && { byPerson: other.withOther }),
  };
  const worked = splitYearWages(ctx.input, thisYear.setup, monthsWages, earned);
  const wages = roundToCents(worked + before);
  const taxAlone = taxAloneOn(ctx, state.balances, thisYear, wages);
  const saved = saving.credits && creditedTotals(saving.credits);
  const onRow = {
    ...share,
    workPay: { total: gross, ...(pay.byPerson && { byPerson: pay.byPerson }) },
    ...(saved && saved.employee + saved.employer > 0
      ? { workContributions: saved }
      : {}),
  };
  return { gross, wages, portfolioRmd: 0, taxAlone, onRow };
}

/** The work months' pay by person: each earner's own, else the household's as `salaryPersonId`'s
 *  (as `salaryByPersonOf` reads a working year's). */
const payByPerson = (
  input: Pick<ProjectionInput, "salaryPersonId">,
  pay: { total: number; byPerson?: Record<number, number> },
) => {
  if (pay.byPerson) return pay.byPerson;
  const id = input.salaryPersonId;
  return id === undefined ? undefined : { [id]: pay.total };
};

/** Whether the year is year 0 as the retirement year, the household paid, but with no job ending
 *  in it (no work months): it is then retired all year, and its pay is left out. */
const payLeftOut = (
  input: Pick<ProjectionInput, "asOfDate" | "retirementYear" | "currentSalary">,
  setup: Pick<DecumulationYear["setup"], "year" | "workMonths">,
) =>
  input.currentSalary > 0 &&
  Object.keys(setup.workMonths ?? {}).length === 0 &&
  setup.year === input.retirementYear &&
  setup.year === input.asOfDate.getFullYear();

/** The work months' `wages` as their tax year reads them (`taxYearWages`). In a split year 0,
 *  each earner worked their work months and the months before the plan: all of them, or those
 *  from their first day at work in year 0. After year 0, as they are. */
function splitYearWages(
  input: Pick<ProjectionInput, "firstYearJobStarts">,
  setup: Pick<DecumulationYear["setup"], "planShare" | "workMonths">,
  wages: number,
  pay: { total: number; byPerson?: Record<number, number> },
): number {
  if (setup.planShare >= 1) return wages;
  const planStart = Math.round(MONTHS_PER_YEAR * (1 - setup.planShare));
  const starts = input.firstYearJobStarts ?? {};
  const earners = Object.entries(setup.workMonths ?? {}).map(
    ([id, months]) => ({
      pay: pay.byPerson?.[Number(id)] ?? pay.total,
      months,
      worked: monthsBeforePlan(planStart, starts[Number(id)]) + months,
    }),
  );
  return taxYearWages(wages, earners);
}

/** The tax ordinary income owes alone, with no draw, unrounded: the year's grown brackets and
 *  deduction on it. A retirement year's work months and a gap year's pay are priced here. */
export function taxAloneOn(
  ctx: Pick<ProjectionContext, "input">,
  balances: ProjectionLoopState["balances"],
  thisYear: Pick<DecumulationYear, "taxRates" | "tables">,
  income: number,
): number {
  const { tables } = thisYear;
  return computeTaxFromSlots({
    slots: [],
    taxableSS: income,
    balances,
    taxRates: {
      ...thisYear.taxRates,
      taxBrackets: tables.grownTaxBrackets,
      standardDeduction: tables.grownStandardDeduction,
      ltcgBrackets: tables.grownLtcgBrackets,
    },
    filingStatus: ctx.input.filingStatus,
    rothTaxableGrowth: 0,
    penaltyCost: 0,
  }).unroundedTaxCost;
}

/** The work months' pay: each earner's own salary for their own months (`workMonths`), each
 *  part kept, when the household tracks each one's pay, else the household's salary for the
 *  year's `workShare`. */
function workMonthsPay(
  { hasPerPersonSalary }: Pick<ProjectionContext, "hasPerPersonSalary">,
  setup: DecumulationYear["setup"],
): { total: number; byPerson?: Record<number, number> } {
  const { workMonths, effectiveSalaryByPerson } = setup;
  if (!hasPerPersonSalary || !workMonths)
    return { total: setup.effectiveSalary * setup.workShare };
  const parts = Object.entries(workMonths).map(([id, months]) => {
    const salary = effectiveSalaryByPerson.get(Number(id));
    if (salary === undefined)
      throw new Error(`Person ${id} has work months but no salary`);
    return [Number(id), (salary * months) / MONTHS_PER_YEAR] as const;
  });
  const total = sumBy(parts, ([, pay]) => pay);
  return { total, byPerson: centsSummingTo(roundToCents(total), parts) };
}

/** Each part in cents, by person id ascending, the last taking what the others leave of
 *  `total`, so the parts always sum to it. */
function centsSummingTo(
  total: number,
  parts: readonly (readonly [number, number])[],
): Record<number, number> {
  const ordered = [...parts].sort(([a], [b]) => a - b);
  const byPerson: Record<number, number> = {};
  let left = total;
  ordered.forEach(([id, pay], index) => {
    const part =
      index === ordered.length - 1 ? roundToCents(left) : roundToCents(pay);
    byPerson[id] = part;
    left -= part;
  });
  return byPerson;
}
