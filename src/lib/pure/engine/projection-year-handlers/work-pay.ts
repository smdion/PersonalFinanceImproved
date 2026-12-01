/** A split retirement year's work months: their pay, its wages and the tax the wages owe alone. */
import { roundToCents } from "../../../utils/math";
import { computeTaxFromSlots } from "../tax-estimation";
import { NO_WAGES, type YearWages } from "../draw-cost";
import type {
  DecumulationYear,
  ProjectionContext,
  ProjectionLoopState,
} from "./types";

/** The work months' pay (`gross`), not drawn for spending: the year's
 *  spending is its retired months'. Its wages sit under the year's draw. */
export type WorkPay = YearWages & { gross: number };

/** A retirement year's work months (UD-02), its months in the plan not retired, are paid their
 *  share of the year's salary; wages are that pay less the pre-tax money it saves (none yet).
 *  Their own tax is the year's brackets and deduction on the wages alone, with no draw. */
export function yearWorkPay(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  thisYear: DecumulationYear,
): WorkPay {
  const { planShare, spendingShare, effectiveSalary } = thisYear.setup;
  const gross = roundToCents(effectiveSalary * (planShare - spendingShare));
  if (gross <= 0) return { ...NO_WAGES, gross: 0 };
  const pretaxSaved = 0;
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
  return { gross, wages, taxOnWages: alone.taxCost };
}
