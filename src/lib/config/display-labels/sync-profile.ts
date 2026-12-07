// Sync profile labels: notes for a budget app whose sync has no profile of its own.

import { remedyText, type CanTake, type Remedy } from "./remedy";

/** Choosing the profile a sync uses (`sync.setLinkedProfile`, admin only). */
const CHOOSE_SYNC_PROFILE: Remedy = {
  gate: "admin",
  how: "Choose a profile in Settings → Integrations.",
  what: "choose a profile in Settings → Integrations",
};

/** Said wherever a budget app's link shows while it names a deleted budget
 *  profile: the sync reads and writes the active one. */
export const staleSyncLinkNote = (canTake: CanTake) =>
  `The budget profile linked for sync no longer exists, so sync uses the active profile. ${remedyText(CHOOSE_SYNC_PROFILE, canTake)}`;

/** Said on the budget page while a budget app is connected with no profile chosen: the sync
 *  reads and writes the active one. */
export const noSyncProfileNote = (canTake: CanTake) =>
  `No budget profile is chosen for sync, so sync uses the active profile. ${remedyText(CHOOSE_SYNC_PROFILE, canTake)}`;
