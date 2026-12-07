/**
 * The household's primary person: the lowest id among those marked primary, else the lowest id,
 * whatever the list's order (a stored household can mark two; a save that marks one clears the rest).
 */
export function getPrimaryPerson<
  T extends { id: number; isPrimaryUser: boolean },
>(people: readonly T[]): T | null {
  const byId = [...people].sort((a, b) => a.id - b.id);
  return byId.find((p) => p.isPrimaryUser) ?? byId[0] ?? null;
}
