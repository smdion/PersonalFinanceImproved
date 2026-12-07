/** The active budget profile; every reader of it goes through here. Two rows
 *  marked active read as the lowest id, the one the budget page lists first. */
export function pickActiveBudgetProfile<
  T extends { id: number; isActive: boolean },
>(profiles: readonly T[]): T | undefined {
  const marked = profiles.filter((p) => p.isActive);
  return marked.sort((a, b) => a.id - b.id)[0];
}
