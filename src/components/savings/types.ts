import type { TargetMode } from "@/lib/config/enum-values";
import type { EFundResult } from "@/lib/pure/savings/efund.types";

/** Canonical savings-goal row shape — was independently redeclared (as
 *  narrower subsets) across ~4 files.
 *  Import this instead of re-declaring a local `RawGoal`. */
export interface RawGoal {
  id: number;
  name: string;
  monthlyContribution: string | null;
  allocationPercent?: string | null;
  isActive: boolean;
  isEmergencyFund: boolean;
  targetDate: string | null;
  targetAmount: string | null;
  targetMode: string;
  parentGoalId: number | null;
  priority: number;
  apiCategoryId?: string | null;
  apiCategoryName?: string | null;
  isApiSyncEnabled?: boolean | null;
  /** The linked category's current-month `budgeted` amount, from the same cache snapshot as
   *  `current`; `null` when not API-linked or no fresh sync data this month. Feeds
   *  `projectGoalBalances`' month-0 math. */
  currentMonthBudgeted?: number | null;
}

export interface PlannedTxForm {
  goalId: number;
  transactionDate: string;
  amount: string;
  description: string;
  isRecurring: boolean;
  recurrenceMonths: string;
}

export const emptyTxForm = (goalId: number): PlannedTxForm => ({
  goalId,
  transactionDate: "",
  amount: "",
  description: "",
  isRecurring: false,
  recurrenceMonths: "",
});

export interface NewFundForm {
  name: string;
  targetAmount: string;
  targetMode: TargetMode;
  targetDate: string;
  parentGoalId?: number | null;
}

interface MonthEvent {
  id: string;
  /** Source row + specific occurrence — needed to target a settle action. */
  plannedTxId: number;
  occurrenceMonth: string;
  amount: number;
  description: string;
}

export interface GoalProjection {
  name: string;
  goalId: number;
  current: number;
  target: number;
  targetMode: TargetMode;
  monthlyAllocation: number;
  monthlyAllocations: number[];
  balances: number[];
  monthEvents: (MonthEvent[] | null)[];
  hasOverride: boolean[];
}

/** The emergency fund figures a fund card reads (calculateEFund's result). */
export type EfundCardFigures = Pick<
  EFundResult,
  "neededAfterRepay" | "targetAmount" | "progress"
>;
