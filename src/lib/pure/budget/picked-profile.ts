import { pickActiveBudgetProfile } from "./active-profile";

/** The profile a pick names, else the active one: a pick naming no profile
 *  reads as none chosen. */
export function pickBudgetProfileOrActive<
  T extends { id: number; isActive: boolean },
>(profiles: T[], pickedId: number | null | undefined): T | undefined {
  return (
    (pickedId ? profiles.find((p) => p.id === pickedId) : undefined) ??
    pickActiveBudgetProfile(profiles)
  );
}
