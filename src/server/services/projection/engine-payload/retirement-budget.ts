/**
 * The Retirement budget a projection spends from: one resolver, so every
 * buildEnginePayload caller spends the same one.
 */
import type * as schema from "@/lib/db/schema";

/** A Budget Profile and column, or a typed yearly amount. A part left out
 *  reads today's Budget: the active profile and column (resolvePhaseExpenses). */
export type RetirementBudgetSource = {
  profileId?: number;
  column?: number;
  annualExpenses?: number;
};

type RetirementProfile = Pick<
  typeof schema.retirementProfiles.$inferSelect,
  | "retirementBudgetProfileId"
  | "retirementBudgetColumn"
  | "retirementBudgetAmount"
>;

/** The Retirement budget for a request: what the request picked, else the
 *  viewed Retirement Profile's own. */
export function resolveRetirementBudget(
  sent: {
    decumulationBudgetProfileId?: number;
    decumulationBudgetColumn?: number;
    decumulationExpenseOverride?: number;
  },
  profile: RetirementProfile | undefined,
): RetirementBudgetSource {
  if (
    sent.decumulationBudgetProfileId !== undefined ||
    sent.decumulationBudgetColumn !== undefined ||
    sent.decumulationExpenseOverride !== undefined
  )
    return {
      profileId: sent.decumulationBudgetProfileId,
      column: sent.decumulationBudgetColumn,
      annualExpenses: sent.decumulationExpenseOverride,
    };
  return {
    profileId: profile?.retirementBudgetProfileId ?? undefined,
    column: profile?.retirementBudgetColumn ?? undefined,
    annualExpenses:
      profile?.retirementBudgetAmount == null
        ? undefined
        : Number(profile.retirementBudgetAmount),
  };
}
