/** A split retirement year's work months: their pay, its wages and the tax the wages owe alone. */
import { roundToCents } from "../../../utils/math";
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

/** A retirement year's work months (UD-02, `workShare`) are paid their share of the year's
 *  salary; wages are that pay less the pre-tax and HSA payroll money it saves (the W-2 rule).
 *  Their own tax is the year's brackets and deduction on the wages alone, with no draw. */
export function yearWorkPay(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
  saving: WorkMonthsSaving,
): WorkPay {
  const { workShare, effectiveSalary } = thisYear.setup;
  const gross = roundToCents(effectiveSalary * workShare);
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
