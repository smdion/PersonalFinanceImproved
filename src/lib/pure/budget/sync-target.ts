import { clampBudgetColumn } from "./item-amount";
import { pickActiveBudgetProfile } from "./active-profile";

type SyncProfile = {
  id: number;
  isActive: boolean;
  columnLabels: readonly string[];
};

/** The profile and column a budget app syncs. With no link, or a link naming
 *  no profile (`staleLink`), `linkedProfileId` is null and the active profile
 *  syncs; `profile` is null only when none is active. */
export type SyncBudgetTarget<P extends SyncProfile> = {
  profile: P | null;
  linkedProfileId: number | null;
  column: number;
  staleLink: boolean;
};

export function resolveSyncTarget<P extends SyncProfile>(
  link:
    | {
        linkedProfileId: number | null;
        linkedColumnIndex: number | null;
      }
    | undefined,
  profiles: P[],
): SyncBudgetTarget<P> {
  const linked =
    link?.linkedProfileId != null
      ? profiles.find((p) => p.id === link.linkedProfileId)
      : undefined;
  const profile = linked ?? pickActiveBudgetProfile(profiles) ?? null;
  // A connection with no column chosen syncs the first.
  const chosen = link?.linkedColumnIndex;
  const firstColumnUnlessChosen = typeof chosen === "number" ? chosen : 0;
  return {
    profile,
    linkedProfileId: linked?.id ?? null,
    column: clampBudgetColumn(profile ?? undefined, firstColumnUnlessChosen),
    staleLink: link?.linkedProfileId != null && linked === undefined,
  };
}

/** The profile the budget page marks as synced, and where its sync buttons
 *  show: the linked one, or the active one a stale link falls back to
 *  (`stale`, said with a note). Null when no link is chosen. */
export function syncedBudgetProfile<P extends SyncProfile>(
  target: SyncBudgetTarget<P>,
): { id: number; stale: boolean } | null {
  if (!target.profile) return null;
  if (target.linkedProfileId === null && !target.staleLink) return null;
  return { id: target.profile.id, stale: target.staleLink };
}
