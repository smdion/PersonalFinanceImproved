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
