import { pickActiveBudgetProfile } from "./active-profile";

/** Each profile as a list shows it: `isActive` only on the one every reader
 *  uses, and `alsoMarkedActive` on any other row stored as active. */
export function profilesWithResolvedActive<
  T extends { id: number; isActive: boolean },
>(profiles: readonly T[]): (T & { alsoMarkedActive?: true })[] {
  const active = pickActiveBudgetProfile(profiles);
  return profiles.map((p) => {
    const isActive = p.id === active?.id;
    if (p.isActive && !isActive)
      return { ...p, isActive, alsoMarkedActive: true as const };
    return { ...p, isActive };
  });
}
