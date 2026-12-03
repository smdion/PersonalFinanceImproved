/** A split retirement year's work months: their pay, its wages and the tax the wages owe alone. */
import { roundToCents, sumBy } from "../../../utils/math";
import { MONTHS_PER_YEAR } from "../../../constants";
import { computeTaxFromSlots } from "../tax-estimation";
import { NO_INCOME_BESIDE, type IncomeBeside } from "../draw-cost";
import { payrollTaxSkipped } from "./working-year-wages";
import type { EngineDecumulationYear } from "../types/projection-result";
import type { AccumulationSlot } from "../types/routing";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** What the work months save: their slots (whose pre-tax money the wages leave out) and the
 *  employee's and employer's totals; absent totals with none. */
export type WorkMonthsSaving = {
  slots: AccumulationSlot[];
  totals?: { employee: number; employer: number };
};

/** The work months' pay (`gross`), not drawn for spending: the year's spending is its retired
 *  months'. Its wages sit under the year's draw; `onRow` is what the row reports of the months. */
export type WorkPay = IncomeBeside & {
  gross: number;
  onRow: Pick<EngineDecumulationYear, "workPay" | "workContributions">;
};

/** A retirement year's work months (UD-02) are paid each earner's share of their salary
 *  (`workMonthsPay`); wages are that pay less the pre-tax and HSA payroll money it saves (the W-2 rule).
 *  Their own tax is the year's brackets and deduction on the wages alone, with no draw. */
export function yearWorkPay(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: Pick<DecumulationYear, "setup" | "taxRates" | "tables">,
  saving: WorkMonthsSaving,
): WorkPay {
  const pay = workMonthsPay(ctx, thisYear.setup);
  const gross = roundToCents(pay.total);
  if (gross <= 0) return { ...NO_INCOME_BESIDE, gross: 0, onRow: {} };
  const pretaxSaved = payrollTaxSkipped(saving.slots);
  const wages = roundToCents(gross - pretaxSaved);
  const taxAlone = taxAloneOn(ctx, state.balances, thisYear, wages);
  const { totals } = saving;
  const onRow = {
    workPay: { total: gross, ...(pay.byPerson && { byPerson: pay.byPerson }) },
    ...(totals && { workContributions: totals }),
  };
  return { gross, wages, portfolioRmd: 0, taxAlone, onRow };
}

/** The tax ordinary income owes alone, with no draw: the year's grown brackets and deduction
 *  on it. A retirement year's work months and a gap year's pay are priced here. */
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
  }).taxCost;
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
