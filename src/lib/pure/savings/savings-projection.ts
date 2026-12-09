/**
 * Sinking-fund balance projection: the one source for "what will this goal's balance be N months
 * from now".
 */

/** A savings goal's planned-transaction row; recurring rows repeat
 *  every `recurrenceMonths`. */
export interface PlannedTransaction {
  id: number;
  goalId: number;
  transactionDate: string;
  description: string;
  amount: number;
  isRecurring: boolean;
  recurrenceMonths: number | null;
  transferPairId?: string | null;
  source?: string;
  /** Occurrence months ("YYYY-MM") already settled for this row. */
  settledOccurrences?: string[];
}

export interface ProjectionGoalInput {
  id: number;
  current: number;
  monthlyAllocation: number;
  /**
   * The linked category's actual current-month `budgeted` amount, or `null` when unknown (not
   * API-linked, or no fresh sync for this month; see `currentMonthBudgetedMap` in `savings.ts`).
   */
  currentMonthBudgeted?: number | null;
}

interface AllocationOverride {
  goalId: number;
  monthDate: string;
  amount: number;
}

interface MonthEventOut {
  /** `${plannedTxId}:${occurrenceMonth}` — stable across re-renders, unlike the
   *  old sequential `ev-${n}` id, and usable directly as a React key. */
  id: string;
  /** Row + occurrence identity — settle actions target this pair. */
  plannedTxId: number;
  occurrenceMonth: string;
  amount: number;
  description: string;
}

interface SavingsProjectionResult {
  monthDates: Date[];
  balances: number[];
  monthEvents: (MonthEventOut[] | null)[];
  monthlyAllocations: number[];
  hasOverride: boolean[];
}

/** `YYYY-MM`: the savings projection's month key, and the savings UI's.
 *  Not `lib/utils/date-keys`' `monthKey` (`YYYY-MM-01`, the budget-API key). */
export function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** `${plannedTxId}:${occurrenceMonth}` — the key settled occurrences are tracked by. */
export function occurrenceKey(
  plannedTxId: number,
  occurrenceMonth: string,
): string {
  return `${plannedTxId}:${occurrenceMonth}`;
}

/** Flattens each row's `settledOccurrences` (from computeSummary) into the
 *  single Set `projectGoalBalances` expects. */
export function buildSettledOccurrencesSet(
  plannedTransactions: PlannedTransaction[],
): Set<string> {
  const set = new Set<string>();
  for (const tx of plannedTransactions) {
    for (const mk of tx.settledOccurrences ?? []) {
      set.add(occurrenceKey(tx.id, mk));
    }
  }
  return set;
}

/**
 * Expands planned transactions (including recurring ones) into per-goal,
 * per-month events, dropping any occurrence present in `settledOccurrences`.
 */
function expandPlannedTransactions(
  plannedTransactions: PlannedTransaction[],
  monthDates: Date[],
  settledOccurrences: Set<string>,
): Map<number, Map<string, MonthEventOut[]>> {
  const txByGoalMonth = new Map<number, Map<string, MonthEventOut[]>>();
  const lastMonth = monthDates[monthDates.length - 1];
  if (!lastMonth) return txByGoalMonth;

  const addEntry = (
    goalId: number,
    plannedTxId: number,
    mk: string,
    amount: number,
    desc: string,
  ) => {
    if (settledOccurrences.has(occurrenceKey(plannedTxId, mk))) return;
    if (!txByGoalMonth.has(goalId)) txByGoalMonth.set(goalId, new Map());
    const m = txByGoalMonth.get(goalId)!;
    if (!m.has(mk)) m.set(mk, []);
    m.get(mk)!.push({
      id: occurrenceKey(plannedTxId, mk),
      plannedTxId,
      occurrenceMonth: mk,
      amount,
      description: desc,
    });
  };

  for (const tx of plannedTransactions) {
    const txDate = new Date(tx.transactionDate + "T00:00:00");
    addEntry(tx.goalId, tx.id, monthKey(txDate), tx.amount, tx.description);
    if (tx.isRecurring && tx.recurrenceMonths && tx.recurrenceMonths > 0) {
      let d = new Date(
        txDate.getFullYear(),
        txDate.getMonth() + tx.recurrenceMonths,
        1,
      );
      while (d <= lastMonth) {
        addEntry(tx.goalId, tx.id, monthKey(d), tx.amount, tx.description);
        d = new Date(d.getFullYear(), d.getMonth() + tx.recurrenceMonths, 1);
      }
    }
  }
  return txByGoalMonth;
}

interface ProjectGoalBalancesOptions {
  now: Date;
  projectionMonths: number;
  plannedTransactions: PlannedTransaction[];
  allocationOverrides?: AllocationOverride[];
  settledOccurrences?: Set<string>;
  /** Optional per-year allocation adjustment (e.g. projected raises). Defaults to identity. */
  allocationForYear?: (baseAmount: number, year: number) => number;
}

/**
 * Walks `projectionMonths` months from `now` for one goal with its planned events and allocation
 * overrides. Month 0 adds max(0, allocation - currentMonthBudgeted) since a live balance already
 * holds what's budgeted (full allocation when null); planned events apply every month they fall in.
 */
export function projectGoalBalances(
  goal: ProjectionGoalInput,
  options: ProjectGoalBalancesOptions,
): SavingsProjectionResult {
  const {
    now,
    projectionMonths,
    plannedTransactions,
    allocationOverrides = [],
    settledOccurrences = new Set<string>(),
    allocationForYear = (base: number) => base,
  } = options;

  const monthDates: Date[] = [];
  for (let i = 0; i < projectionMonths; i++) {
    monthDates.push(new Date(now.getFullYear(), now.getMonth() + i, 1));
  }

  const goalTx = plannedTransactions.filter((t) => t.goalId === goal.id);
  const txByMonth = expandPlannedTransactions(
    goalTx,
    monthDates,
    settledOccurrences,
  ).get(goal.id);

  const overrideMap = new Map<string, number>();
  for (const o of allocationOverrides) {
    if (o.goalId !== goal.id) continue;
    const d = new Date(o.monthDate + "T00:00:00");
    overrideMap.set(monthKey(d), o.amount);
  }

  const balances: number[] = [];
  const monthEvents: (MonthEventOut[] | null)[] = [];
  const monthlyAllocations: number[] = [];
  const hasOverride: boolean[] = [];
  let balance = goal.current;

  for (let i = 0; i < projectionMonths; i++) {
    const mk = monthKey(monthDates[i]!);
    const events = txByMonth?.get(mk) ?? null;
    const overrideAmount = overrideMap.get(mk);
    const year = monthDates[i]!.getFullYear();
    const defaultAllocation = allocationForYear(goal.monthlyAllocation, year);
    const allocation =
      overrideAmount !== undefined ? overrideAmount : defaultAllocation;
    if (i === 0 && goal.currentMonthBudgeted != null) {
      // Real evidence, not a date guess — see this function's own
      // docblock for why this is `max(0, allocation - budgeted)`, not a
      // binary skip.
      balance += Math.max(0, allocation - goal.currentMonthBudgeted);
    } else {
      balance += allocation;
    }
    if (events) {
      for (const ev of events) balance += ev.amount;
    }
    balances.push(balance);
    monthEvents.push(events);
    monthlyAllocations.push(allocation);
    hasOverride.push(overrideAmount !== undefined);
  }

  return { monthDates, balances, monthEvents, monthlyAllocations, hasOverride };
}

interface UpcomingOccurrence {
  tx: PlannedTransaction;
  date: Date;
  occurrenceMonth: string;
}

/**
 * Unsettled occurrences dated `now`'s day or later in the `horizonMonths` months from `now`'s month,
 * soonest first: the one rule for every "upcoming" figure. Repeats keep the walk's months and the
 * row's day (or the month's last).
 */
export function upcomingOccurrences(
  plannedTransactions: PlannedTransaction[],
  now: Date,
  horizonMonths: number,
): UpcomingOccurrence[] {
  const settled = buildSettledOccurrencesSet(plannedTransactions);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth() + horizonMonths, 1);
  const out: UpcomingOccurrence[] = [];
  for (const tx of plannedTransactions) {
    const first = new Date(tx.transactionDate + "T00:00:00");
    // A row without a positive period is one-time, as in the walk.
    const every =
      tx.isRecurring && tx.recurrenceMonths && tx.recurrenceMonths > 0
        ? tx.recurrenceMonths
        : 0;
    for (let k = 0; ; k += every) {
      const y = first.getFullYear();
      const m = first.getMonth() + k;
      const lastDay = new Date(y, m + 1, 0).getDate();
      const date = new Date(y, m, Math.min(first.getDate(), lastDay));
      // Not `>=`: an unreadable date must end the loop, not repeat forever.
      if (!(date < end)) break;
      const occurrenceMonth = monthKey(date);
      if (date >= today && !settled.has(occurrenceKey(tx.id, occurrenceMonth)))
        out.push({ tx, date, occurrenceMonth });
      if (every === 0) break;
    }
  }
  return out.sort(
    (a, b) => a.date.getTime() - b.date.getTime() || a.tx.id - b.tx.id,
  );
}

/** The planned spending among `occurrences`: withdrawals, not deposits, and
 *  not transfers between funds, which move money without spending it. */
export function plannedWithdrawals(
  occurrences: UpcomingOccurrence[],
): UpcomingOccurrence[] {
  return occurrences.filter((o) => o.tx.amount < 0 && !o.tx.transferPairId);
}

/** Per-earner inputs for computeDerivedPoolByYear. */
export interface PoolGrowthEarner {
  netPay: number;
  /** Regular pay periods per month — used only when budgetPerMonth is absent. */
  periodsPerYear: number;
  /** Regular-checks-only periods per month (extra biweekly checks route
   *  separately, not budget income) — preferred over periodsPerYear/12 when present. */
  budgetPerMonth?: number;
  /** Year (as a string key, e.g. "2027") → stored raise for that year. */
  yearlyGrowth?: Record<string, { type: "pct" | "dollar"; value: number }>;
}

/**
 * The monthly savings pool by year: `startYear` is today's `maxMonthlyFunding`; each later year
 * compounds every earner's stored raise rates onto current net pay, budget expenses held flat.
 */
export function computeDerivedPoolByYear(
  earners: PoolGrowthEarner[],
  params: {
    startYear: number;
    projectionYears: number;
    maxMonthlyFunding: number;
    budgetMonthlyTotal: number;
  },
): Map<number, number> {
  const { startYear, projectionYears, maxMonthlyFunding, budgetMonthlyTotal } =
    params;
  const derivedPoolByYear = new Map<number, number>();
  derivedPoolByYear.set(startYear, maxMonthlyFunding);

  for (let year = startYear + 1; year <= startYear + projectionYears; year++) {
    let projectedMonthlyNet = 0;
    for (const earner of earners) {
      const perMonth = earner.budgetPerMonth ?? earner.periodsPerYear / 12;
      const raises = earner.yearlyGrowth ?? {};
      let netPerCheck = earner.netPay;
      for (let y = startYear + 1; y <= year; y++) {
        const e = raises[String(y)];
        if (!e || e.value === 0) continue;
        netPerCheck =
          e.type === "pct"
            ? netPerCheck * (1 + e.value / 100)
            : netPerCheck + e.value;
      }
      projectedMonthlyNet += netPerCheck * perMonth;
    }
    derivedPoolByYear.set(
      year,
      Math.max(0, projectedMonthlyNet - budgetMonthlyTotal),
    );
  }

  return derivedPoolByYear;
}
