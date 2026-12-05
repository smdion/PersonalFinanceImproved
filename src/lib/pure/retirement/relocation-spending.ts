/** A relocation scenario's spending, a year at a time, as the FI projection's engine reads it. */
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { budgetShareLeft, isWorkingYear } from "@/lib/pure/engine";
import {
  purchaseMonthlyForYear,
  type precomputePurchases,
} from "@/lib/pure/retirement/relocation";

/**
 * The relocation's monthly spending as budget overrides for every working year from a year on.
 * Years are keyed to the engine's year 0 (the snapshot's year, which can trail the calendar),
 * so year N carries N years of inflation exactly like the engine's own un-overridden expenses.
 */
export function relocationExpenseSchedule(
  base: Pick<ProjectionInput, "asOfDate" | "expenseEndings" | "retirementYear">,
  spending: { annual: number; inflationRate: number },
  adjustments: readonly { year: number; monthlyExpenses: number }[],
  purchases: ReturnType<typeof precomputePurchases>,
) {
  const engineBaseYear = base.asOfDate.getFullYear();
  const adjustmentByYear = new Map(
    adjustments.map((a) => [a.year, a.monthlyExpenses]),
  );
  // A year's spending, monthly: its typed adjustment as typed, else the budget inflated
  // less the lines ended by then (the engine's own trimming); plus its large purchases.
  const monthlyFor = (y: number) =>
    (adjustmentByYear.get(y) ??
      (spending.annual / 12) *
        Math.pow(1 + spending.inflationRate, y - engineBaseYear) *
        budgetShareLeft(base.expenseEndings, "accumulation", y)) +
    purchaseMonthlyForYear(y, purchases);
  // Stops at the first retirement year: a budget override there replaces the seeded
  // retirement budget (and later years inflate from it).
  return (from: number) => {
    const schedule: { year: number; value: number }[] = [];
    for (let y = from; isWorkingYear(base, y); y++)
      schedule.push({ year: y, value: monthlyFor(y) });
    return schedule;
  };
}
