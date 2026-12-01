/** A split retirement year's work months: their pay, its wages and the tax the wages owe alone. */
import { roundToCents, sumBy } from "../../../utils/math";
import { MONTHS_PER_YEAR } from "../../../constants";
import { computeTaxFromSlots } from "../tax-estimation";
import { NO_WAGES, type YearWages } from "../draw-cost";
import { payrollTaxSkipped } from "./working-year-wages";
import type { WorkMonthsSaving } from "./year-start";
import type { EngineDecumulationYear } from "../types/projection-result";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The work months' pay (`gross`), not drawn for spending: the year's spending is its retired
 *  months'. Its wages sit under the year's draw; `onRow` is what the row reports of the months. */
export type WorkPay = YearWages & {
  gross: number;
  onRow: Pick<EngineDecumulationYear, "workPay" | "workContributions">;
};

/** A retirement year's work months (UD-02) are paid each earner's share of their salary
 *  (`workMonthsPay`); wages are that pay less the pre-tax and HSA payroll money it saves (the W-2 rule).
 *  Their own tax is the year's brackets and deduction on the wages alone, with no draw. */
export function yearWorkPay(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  saving: WorkMonthsSaving,
): WorkPay {
  const gross = roundToCents(workMonthsPay(ctx, thisYear.setup));
  if (gross <= 0) return { ...NO_WAGES, gross: 0, onRow: {} };
  const pretaxSaved = payrollTaxSkipped(saving.slots);
  const wages = roundToCents(gross - pretaxSaved);
  const { tables } = thisYear;
  const alone = computeTaxFromSlots({
    slots: [],
    taxableSS: wages,
    balances: state.balances,
    taxRates: {
      ...thisYear.taxRates,
      taxBrackets: tables.grownTaxBrackets,
      standardDeduction: tables.grownStandardDeduction,
      ltcgBrackets: tables.grownLtcgBrackets,
    },
    filingStatus: ctx.input.filingStatus,
    rothTaxableGrowth: 0,
    penaltyCost: 0,
  });
  const { totals } = saving;
  const onRow = {
    workPay: gross,
    ...(totals && { workContributions: totals }),
  };
  return { gross, wages, taxOnWages: alone.taxCost, onRow };
}

/** The work months' pay: each earner's own salary for their own months (`workMonths`) when the
 *  household tracks each one's pay, else the household's salary for the year's `workShare`. */
function workMonthsPay(
  { hasPerPersonSalary }: Pick<ProjectionContext, "hasPerPersonSalary">,
  setup: DecumulationYear["setup"],
): number {
  const { workMonths, effectiveSalaryByPerson } = setup;
  if (!hasPerPersonSalary || !workMonths)
    return setup.effectiveSalary * setup.workShare;
  return sumBy(Object.entries(workMonths), ([id, months]) => {
    const salary = effectiveSalaryByPerson.get(Number(id));
    if (salary === undefined)
      throw new Error(`Person ${id} has work months but no salary`);
    return (salary * months) / MONTHS_PER_YEAR;
  });
}
