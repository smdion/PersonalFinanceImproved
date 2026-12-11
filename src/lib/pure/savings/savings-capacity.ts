/**
 * Pure calculator for savings capacity (budget leftover available for savings goals).
 * Enables per-column cross-mode comparison.
 */
import { roundToCents, safeDivide, sumBy } from "@/lib/utils/math";
import { toNumber, toNumberOrNull } from "@/lib/utils/numbers";

/** Minimal person shape needed for capacity calculation. */
export interface CapacityPerson {
  paycheck: { netPay: number; periodsPerYear: number } | null;
  job: unknown | null;
  budgetPerMonth?: number;
}

/** Minimal shape of a budget.computeActiveSummary-style response needed to
 *  derive a single "monthly spend" figure — weighted-blended when the
 *  profile uses month-weighted modes, otherwise the flat column total. */
interface BudgetMonthlyTotalSource {
  result: { totalMonthly: number } | null;
  columnMonths?: number[] | null;
  weightedAnnualTotal?: number | null;
}

/**
 * One "monthly spend" figure from a budget summary: weighted profiles blend to a typical month
 * (weightedAnnualTotal / 12); others use the single column's totalMonthly.
 */
export function deriveBudgetMonthlyTotal(
  budgetSummary: BudgetMonthlyTotalSource | null | undefined,
): number | null {
  if (!budgetSummary?.result) return null;
  return budgetSummary.columnMonths
    ? (budgetSummary.weightedAnnualTotal ?? 0) / 12
    : budgetSummary.result.totalMonthly;
}

/**
 * Compute the maximum monthly funding available for savings goals.
 * Returns null if inputs are insufficient (no paycheck data or no active earners).
 */
export function computeMaxMonthlyFunding(
  people: CapacityPerson[],
  budgetMonthlyTotal: number,
): number | null {
  const activePeople = people.filter((d) => d.paycheck && d.job);
  if (activePeople.length === 0) return null;

  const monthlyNet = activePeople.reduce((sum, d) => {
    const pc = d.paycheck!;
    const perMonth = d.budgetPerMonth ?? pc.periodsPerYear / 12;
    return sum + pc.netPay * perMonth;
  }, 0);

  return monthlyNet - budgetMonthlyTotal;
}

/** One active goal's funding in a budget profile: a % goal when its percent is set. */
export interface GoalFunding {
  allocationPercent: number | null;
  monthlyContribution: number;
}

export interface SavingsPoolFill {
  /** Each goal's monthly amount, in input order. */
  amounts: number[];
  /** A % goal's percent of the base after scaling; null for a $ goal. */
  shares: (number | null)[];
  /** The surplus left after the $ goals; null with no surplus known. */
  percentBase: number | null;
  percentsOver100: boolean;
  dollarsOverSurplus: boolean;
}

/**
 * Fills the surplus: $ goals take their amounts first, then each % goal gets p × the rest,
 * scaled down when the percents total over 100. With no surplus a % goal keeps its stored amount.
 */
export function fillSavingsPool(
  goals: readonly GoalFunding[],
  surplus: number | null,
): SavingsPoolFill {
  const isDollar = (g: GoalFunding) => g.allocationPercent === null;
  const dollars = sumBy(goals.filter(isDollar), (g) => g.monthlyContribution);
  const percentTotal = totalPercent(goals.map((g) => g.allocationPercent));
  const percentScale = over100(percentTotal)
    ? safeDivide(100, percentTotal, 1)
    : 1;
  const percentBase = surplus === null ? null : Math.max(0, surplus - dollars);
  const shares = goals.map((g) =>
    g.allocationPercent === null ? null : g.allocationPercent * percentScale,
  );
  return {
    amounts: goals.map((g, i) => {
      const share = shares[i];
      if (share == null || percentBase === null) return g.monthlyContribution;
      return roundToCents((share / 100) * percentBase);
    }),
    shares,
    percentBase,
    percentsOver100: over100(percentTotal),
    dollarsOverSurplus: surplus !== null && dollars > 0 && dollars > surplus,
  };
}

/** The % goals' percents summed; a $ goal (null) adds none. */
function totalPercent(percents: readonly (number | null)[]): number {
  return sumBy(percents, (p) => (p === null ? 0 : p));
}

/** Over 100 at the stored 3 places, so float noise in the sum never flags. */
function over100(percentTotal: number): boolean {
  return Math.round(percentTotal * 1000) > 100_000;
}

/** An amount as a percent of the base, to 3 places (the stored decimal(6,3)). */
function percentOfBase(amount: number, base: number | null): number | null {
  const ratio = base === null ? null : safeDivide(amount, base, null);
  return ratio === null ? null : Math.round(ratio * 100_000) / 1000;
}

export type LockInRefusal =
  | { reason: "noBase" }
  | { reason: "overBase"; index: number }
  | { reason: "over100" };

/**
 * "Update %": each target % goal's dollars as a percent of the base, in `targets` order. Refused
 * with no base, when a goal takes more than it, or when the percents would total over 100.
 */
export function lockInPercents(
  goals: readonly GoalFunding[],
  surplus: number | null,
  targets: readonly number[],
): { percents: number[] } | LockInRefusal {
  const base = fillSavingsPool(goals, surplus).percentBase;
  if (base === null || base <= 0) return { reason: "noBase" };
  const over = targets.find((i) => goals[i]!.monthlyContribution > base);
  if (over !== undefined) return { reason: "overBase", index: over };
  const percents = targets.map((i) =>
    percentOfBase(goals[i]!.monthlyContribution, base)!,
  );
  const next = goals.map((g) => g.allocationPercent);
  targets.forEach((i, k) => (next[i] = percents[k]!));
  return over100(totalPercent(next)) ? { reason: "over100" } : { percents };
}

/**
 * A goal's funding once its $ or % is typed, stored at its fill amount. Typing $ keeps its kind:
 * a % goal becomes the percent of the base those dollars are (at most 100). Typing % makes a % goal.
 */
export function fundingAfterEdit(
  goals: readonly GoalFunding[],
  surplus: number | null,
  index: number,
  edit: { dollars: number } | { percent: number },
): GoalFunding {
  const goal = goals[index]!;
  if ("dollars" in edit) {
    const base = fillSavingsPool(goals, surplus).percentBase;
    const percent =
      goal.allocationPercent === null
        ? null
        : percentOfBase(edit.dollars, base);
    // A $ goal, or a % goal with no base to divide by, stores the dollars typed.
    if (percent === null)
      return {
        allocationPercent: goal.allocationPercent,
        monthlyContribution: edit.dollars,
      };
    return fundingAfterEdit(goals, surplus, index, {
      percent: Math.min(100, percent),
    });
  }
  const next = goals.map((g, i) =>
    i === index ? { ...g, allocationPercent: edit.percent } : g,
  );
  return {
    allocationPercent: edit.percent,
    monthlyContribution: fillSavingsPool(next, surplus).amounts[index]!,
  };
}

/** A goal row as the savings summary returns it: stored decimals as text. */
interface PoolGoalRow {
  id: number;
  isActive: boolean;
  allocationPercent?: string | null;
  monthlyContribution: string | null;
}

/** The active goals' funding by id, with their fill: what the Savings page reads. */
export interface SavingsPool {
  surplus: number | null;
  ids: number[];
  goals: GoalFunding[];
  fill: SavingsPoolFill;
}

export function buildSavingsPool(
  rows: readonly PoolGoalRow[],
  surplus: number | null,
): SavingsPool {
  const active = rows.filter((r) => r.isActive);
  const goals = active.map((r) => ({
    allocationPercent: toNumberOrNull(r.allocationPercent),
    monthlyContribution: toNumber(r.monthlyContribution),
  }));
  return {
    surplus,
    ids: active.map((r) => r.id),
    goals,
    fill: fillSavingsPool(goals, surplus),
  };
}
