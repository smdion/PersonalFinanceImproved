/**
 * The Retirement budget a Retirement Profile holds, resolved in one place: the
 * projection, the loan-line choices and the column shift all read it here.
 */
import { storedAmount, storedColumn } from "@/lib/utils/stored-integer";
import { pickBudgetProfileOrActive } from "./picked-profile";

/** The Retirement budget columns a Retirement Profile row stores. */
type RetirementBudgetHolder = {
  name: string;
  retirementBudgetProfileId: number | null;
  retirementBudgetColumn: number | null;
  retirementBudgetAmount: string | null;
};

/** A Budget Profile and column, or a typed yearly amount. */
export type RetirementBudget<P> = {
  /** The picked Budget Profile, else the active one (no pick, or a pick naming no profile). */
  profile: P | undefined;
  /** A pick names a profile that is gone: today's Budget applies, its column too. */
  pickGone: boolean;
  /** The column; left out when unreadable or the pick is gone (the active column applies). */
  column?: number;
  /** The typed yearly amount; left out when none or unreadable (the budget's lines apply). */
  annualExpenses?: number;
  notes: string[];
};

/** The Retirement budget the viewed Retirement Profile holds. A stored column
 *  below 0, or an amount that isn't $0 or more, is left out, with a note. */
export function resolveRetirementBudget<
  P extends { id: number; isActive: boolean },
>(
  holder: RetirementBudgetHolder | undefined,
  budgetProfiles: P[],
): RetirementBudget<P> {
  const pickedId = holder?.retirementBudgetProfileId ?? null;
  const pickGone =
    pickedId !== null && !budgetProfiles.some((p) => p.id === pickedId);
  const savedColumn = holder?.retirementBudgetColumn ?? null;
  const savedAmount = holder?.retirementBudgetAmount ?? null;
  const column = storedColumn(savedColumn, undefined);
  const annualExpenses = storedAmount(savedAmount, undefined);
  const unreadable = (part: string, reads: string) =>
    `The Retirement budget ${part} saved in Retirement Profile "${holder?.name}" can't be read, so ${reads}. Set it again on its Retirement tab.`;
  return {
    profile: pickBudgetProfileOrActive(budgetProfiles, pickedId),
    pickGone,
    column: pickGone ? undefined : column,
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
