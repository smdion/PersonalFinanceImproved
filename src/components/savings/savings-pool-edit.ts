import { poolShareLabel } from "@/lib/config/display-labels/savings";
import {
  fundingAfterEdit,
  type GoalFunding,
  type SavingsPool,
} from "@/lib/pure/savings/savings-capacity";

type FundingEdit = { dollars: number } | { percent: number };

/** Saves a goal's changed fields; a null percent makes it a $ goal. */
export type GoalUpdateMulti = (
  goalId: number,
  fields: Record<string, string | null>,
) => void;

/** A % goal's scaled percent of the pool after $ goals; null for a $ goal or one not in it. */
export function poolShare(
  pool: SavingsPool,
  goalId: number | undefined,
): number | null {
  if (goalId === undefined) return null;
  return pool.fill.shares[pool.ids.indexOf(goalId)] ?? null;
}

/** poolShare in words, as the fund cards show it. */
export function poolShareText(
  pool: SavingsPool,
  goalId: number | undefined,
): string | null {
  const share = poolShare(pool, goalId);
  return share === null ? null : poolShareLabel(share);
}

/** A goal's funding once its $ or % is typed (fundingAfterEdit); null when it isn't in the pool. */
export function goalFundingAfterEdit(
  pool: SavingsPool,
  goalId: number,
  edit: FundingEdit,
): GoalFunding | null {
  const index = pool.ids.indexOf(goalId);
  if (index < 0) return null;
  return fundingAfterEdit(pool.goals, pool.surplus, index, edit);
}

/** The fields that edit saves, as the goal update handlers take them; null outside the pool. */
export function poolEditFields(
  pool: SavingsPool,
  goalId: number,
  edit: FundingEdit,
): Record<string, string | null> | null {
  const funding = goalFundingAfterEdit(pool, goalId, edit);
  if (funding === null) return null;
  const percent = funding.allocationPercent;
  return {
    monthlyContribution: funding.monthlyContribution.toFixed(2),
    allocationPercent: percent === null ? null : percent.toFixed(3),
  };
}
