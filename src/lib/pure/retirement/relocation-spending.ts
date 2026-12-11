/** A relocation scenario's spending: today's, for the analysis card, and a year at a time, for the FI projection. */
import type {
  BudgetYearOverride,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { budgetShareLeft, isWorkingYear } from "@/lib/pure/engine";
import { computeBudgetAnnualTotal } from "@/lib/pure/budget/annual-total";
import { clampBudgetColumn } from "@/lib/pure/budget/item-amount";
import { flatDeflator } from "@/lib/pure/simulation/dollars";
import type {
  RelocationReason,
  RelocationSide,
} from "@/lib/config/relocation-reasons";
import {
  purchaseMonthlyForYear,
  type precomputePurchases,
} from "@/lib/pure/retirement/relocation";
import type {
  RelocationLargePurchase,
  RelocationYearAdjustment,
} from "@/lib/pure/retirement/relocation.types";
import {
  largePurchaseNoTermNote,
  largePurchaseReadNote,
  type LargePurchaseReadField,
} from "@/lib/config/display-labels/relocation";
import { yearAdjustmentGap } from "@/lib/pure/retirement/year-adjustment-gap";
import { yearAdjustmentBudget } from "@/lib/pure/retirement/year-adjustment-budget";

/** A Budget Profile's monthly total per column, its linked lines resolved under one scenario's profiles. */
export type ProfileColumnTotals = {
  id: number;
  columnLabels: readonly string[];
  columnMonths: number[] | null;
  columnTotals: number[];
};

/**
 * A profile's monthly spending in a column: a weighted profile weighs every column by its months,
 * else the column clamped to the profile's. With one total per column label, the totals sum as one
 * line holding them, so this is the projection's own budget total (`computeBudgetAnnualTotal`).
 */
function profileColumnMonthly(
  profile: ProfileColumnTotals,
  column: number,
): number {
  return (
    computeBudgetAnnualTotal(
      [{ amounts: profile.columnTotals }],
      clampBudgetColumn(profile, column),
      profile,
    ) / 12
  );
}

/** A comparison's two typed monthly amounts as stored, null where a scenario has none. */
type TypedAmounts = {
  currentExpenseOverride: number | null;
  relocationExpenseOverride: number | null;
};

/**
 * Each scenario's typed monthly amount as read, and a reason per one read as none. A negative
 * amount (the save refuses one; a stored scenario can hold one) reads as none, so that scenario
 * spends its Budget Profile.
 */
export function readTypedAmounts(typed: TypedAmounts): {
  current: number | null;
  relocation: number | null;
  reasons: RelocationReason[];
} {
  const reasons: RelocationReason[] = [];
  const read = (amount: number | null, side: RelocationSide) => {
    if (amount === null || amount >= 0) return amount;
    reasons.push({ kind: "typed-amount-below-zero", side, monthly: amount });
    return null;
  };
  return {
    current: read(typed.currentExpenseOverride, "current"),
    relocation: read(typed.relocationExpenseOverride, "relocation"),
    reasons,
  };
}

const atLeastZero = (stored: number) => Math.max(0, stored);
const rateFromZeroToOne = (stored: number) => Math.min(1, atLeastZero(stored));
const wholeYearsToFifty = (stored: number) =>
  Math.min(50, atLeastZero(Math.round(stored)));

/** Each large purchase field and the nearest value to a stored one that the save takes. */
const PURCHASE_FIELD_READS: readonly [
  LargePurchaseReadField,
  (stored: number) => number,
][] = [
  ["purchasePrice", atLeastZero],
  ["downPaymentPercent", rateFromZeroToOne],
  ["loanRate", rateFromZeroToOne],
  ["loanTermYears", wholeYearsToFifty],
  ["ongoingMonthlyCost", atLeastZero],
  ["saleProceeds", atLeastZero],
];

/**
 * Each large purchase as read, and a note per field read differently. A stored purchase can hold
 * a value the save refuses; that field reads as the nearest value the save takes. A financed
 * purchase with no loan term (or a term of 0) has no payments to spread, so it reads as all cash.
 */
export function readLargePurchases(
  purchases: readonly RelocationLargePurchase[],
): { purchases: RelocationLargePurchase[]; notes: string[] } {
  const notes: string[] = [];
  const read = purchases.map((purchase) => {
    const readPurchase = { ...purchase };
    for (const [field, nearest] of PURCHASE_FIELD_READS) {
      const stored = purchase[field];
      if (stored === undefined) continue;
      const value = nearest(stored);
      if (value === stored) continue;
      readPurchase[field] = value;
      notes.push(largePurchaseReadNote(purchase.name, field, stored, value));
    }
    const financed = (readPurchase.downPaymentPercent ?? 1) < 1;
    if (financed && !readPurchase.loanTermYears) {
      readPurchase.downPaymentPercent = 1;
      notes.push(largePurchaseNoTermNote(purchase.name, purchase.purchaseYear));
    }
    return readPurchase;
  });
  return { purchases: read, notes };
}

/** A comparison's typed amounts and large purchases as both queries read them, the typed amounts' reasons and the purchases' notes. */
export function readScenarioAmounts(
  scenario: TypedAmounts & {
    largePurchases: readonly RelocationLargePurchase[];
  },
) {
  const typed = readTypedAmounts(scenario);
  const purchases = readLargePurchases(scenario.largePurchases);
  return {
    current: typed.current,
    relocation: typed.relocation,
    largePurchases: purchases.purchases,
    reasons: typed.reasons,
    notes: purchases.notes,
  };
}

/** A scenario's monthly spending today: its typed amount, else its profile's column; null when no profile has its id. */
export function scenarioMonthlySpending(
  totals: readonly ProfileColumnTotals[],
  scenario: { profileId: number; column: number; typedMonthly: number | null },
): number | null {
  const profile = totals.find((p) => p.id === scenario.profileId);
  if (!profile) return null;
  return (
    scenario.typedMonthly ?? profileColumnMonthly(profile, scenario.column)
  );
}

/** A year adjustment's monthly spending, in today's dollars. */
export type ResolvedYearAdjustment = { year: number; monthlyExpenses: number };

/**
 * Each year adjustment's monthly spending. One typed in keeps its amount; one naming a Budget
 * Profile and column spends that column from `totals`. One naming a profile absent from `totals`,
 * or no column, or typed below $0, is left out: its year spends the budget, and a reason names it.
 */
export function resolveYearAdjustments<A extends RelocationYearAdjustment>(
  adjustments: readonly A[],
  totals: readonly ProfileColumnTotals[],
): {
  adjustments: (A & ResolvedYearAdjustment)[];
  reasons: RelocationReason[];
} {
  const resolved: (A & ResolvedYearAdjustment)[] = [];
  const reasons: RelocationReason[] = [];
  for (const adjustment of adjustments) {
    const gap = yearAdjustmentGap(adjustment, totals);
    const budget = yearAdjustmentBudget(adjustment);
    const profile = budget && totals.find((p) => p.id === budget.profileId);
    if (gap)
      reasons.push({ kind: "year-adjustment-gap", year: adjustment.year, gap });
    // With no gap, an adjustment with no profile is a typed amount.
    else if (!profile || budget.column == null) resolved.push(adjustment);
    else
      resolved.push({
        ...adjustment,
        monthlyExpenses: profileColumnMonthly(profile, budget.column),
      });
  }
  return { adjustments: resolved, reasons };
}

/**
 * The relocation's monthly spending as budget overrides for every working year from a year on.
 * Years are keyed to the engine's year 0 (the snapshot's year, which can trail the calendar),
 * so year N carries N years of inflation exactly like the engine's own un-overridden expenses.
 */
export function relocationExpenseSchedule(
  base: Pick<ProjectionInput, "asOfDate" | "expenseEndings" | "retirementYear">,
  spending: { annual: number; inflationRate: number },
  adjustments: readonly ResolvedYearAdjustment[],
  purchases: ReturnType<typeof precomputePurchases>,
) {
  const prices = flatDeflator(
    base.asOfDate.getFullYear(),
    spending.inflationRate,
  );
  const adjustmentByYear = new Map(adjustments.map((a) => [a.year, a]));
  const inflation = (y: number) => prices.indexOf(y);
  // A year's spending, monthly, inflated from today: its adjustment, else the budget less the
  // lines ended by then (the engine's own trimming); plus its large purchases.
  const monthlyFor = (y: number) => {
    const adjustment = adjustmentByYear.get(y);
    const spent = adjustment
      ? adjustment.monthlyExpenses * inflation(y)
      : (spending.annual / 12) *
        inflation(y) *
        budgetShareLeft(base.expenseEndings, "accumulation", y);
    return spent + purchaseMonthlyForYear(y, purchases);
  };
  // Stops at the first retirement year: a budget override there replaces the seeded
  // retirement budget (and later years inflate from it).
  // Each row is already inflated to its year, so the engine spends it as typed.
  return (from: number) => {
    const schedule: BudgetYearOverride[] = [];
    for (let y = from; isWorkingYear(base, y); y++)
      schedule.push({ year: y, value: monthlyFor(y), nominal: true });
    return schedule;
  };
}
