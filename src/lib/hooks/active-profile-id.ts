/**
 * The active profile a saved id names: none chosen, marked missing, when the id names no
 * profile (a restore, a manual edit) or the saved value isn't an id. Nothing is written;
 * the Profiles and Plans picker says so, and choosing a profile there saves a new id.
 */
export function resolveActiveProfileId(
  savedId: number | null,
  profiles: readonly { id: number }[] | undefined,
  savedUnreadable: boolean,
): { id: number | null; missing: boolean } {
  if (savedUnreadable) return { id: null, missing: true };
  if (savedId == null || !profiles) return { id: savedId, missing: false };
  return profiles.some((p) => p.id === savedId)
    ? { id: savedId, missing: false }
    : { id: null, missing: true };
}
