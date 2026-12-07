/**
 * The Retirement budget a projection spends from: one resolver, so every
 * buildEnginePayload caller spends the same one.
 */
import type * as schema from "@/lib/db/schema";
import { storedAmount, storedColumn } from "@/lib/utils/stored-integer";

/** A Budget Profile and column, or a typed yearly amount. A part left out
 *  reads today's Budget: the active profile and column (resolvePhaseExpenses). */
export type RetirementBudgetSource = {
  profileId?: number;
  column?: number;
  annualExpenses?: number;
};

type RetirementProfile = Pick<
  typeof schema.retirementProfiles.$inferSelect,
  | "name"
  | "retirementBudgetProfileId"
  | "retirementBudgetColumn"
  | "retirementBudgetAmount"
>;

/** The Retirement budget the viewed Retirement Profile holds. A stored column
 *  below 0, or an amount that isn't $0 or more, is left out, with a note. */
export function resolveRetirementBudget(
  profile: RetirementProfile | undefined,
): RetirementBudgetSource & { notes: string[] } {
  const savedColumn = profile?.retirementBudgetColumn ?? null;
  const savedAmount = profile?.retirementBudgetAmount ?? null;
  const column = storedColumn(savedColumn, undefined);
  const annualExpenses = storedAmount(savedAmount, undefined);
  const unreadable = (part: string, reads: string) =>
    `The Retirement budget ${part} saved in Retirement Profile "${profile?.name}" can't be read, so ${reads}. Set it again on its Retirement tab.`;
  return {
    profileId: profile?.retirementBudgetProfileId ?? undefined,
    column,
    annualExpenses,
    notes: [
      ...(savedColumn !== null && column === undefined
        ? [unreadable("column", "this uses the active column")]
        : []),
      ...(savedAmount !== null && annualExpenses === undefined
        ? [unreadable("amount", "this spends the budget's lines")]
        : []),
    ],
  };
}
