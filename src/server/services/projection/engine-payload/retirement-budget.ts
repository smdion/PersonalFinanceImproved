/**
 * The Retirement budget a projection spends from: one resolver, so every
 * buildEnginePayload caller spends the same one.
 */

/** A Budget Profile and column, or a typed yearly amount. A part left out
 *  reads today's Budget: the active profile and column (resolvePhaseExpenses). */
export type RetirementBudgetSource = {
  profileId?: number;
  column?: number;
  annualExpenses?: number;
};

/** The Retirement budget for a request: what the request picked. */
export function resolveRetirementBudget(sent: {
  decumulationBudgetProfileId?: number;
  decumulationBudgetColumn?: number;
  decumulationExpenseOverride?: number;
}): RetirementBudgetSource {
  return {
    profileId: sent.decumulationBudgetProfileId,
    column: sent.decumulationBudgetColumn,
    annualExpenses: sent.decumulationExpenseOverride,
  };
}
