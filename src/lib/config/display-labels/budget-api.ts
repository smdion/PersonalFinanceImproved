// Budget API labels: the connected provider's name in sync messages.

import { BUDGET_SERVICES, isBudgetApiService } from "../budget-apps";

/** Said wherever a budget app's link shows while it names a deleted budget
 *  profile: the sync reads and writes the active one. */
export const STALE_SYNC_LINK_NOTE =
  "The budget profile linked for sync no longer exists, so sync uses the active profile. Choose a profile in Settings → Integrations.";

/** Said on the budget page while a budget app is connected with no profile chosen: the sync
 *  reads and writes the active one. */
export const NO_SYNC_PROFILE_NOTE =
  "No budget profile is chosen for sync, so sync uses the active profile. Choose a profile in Settings → Integrations.";

/** Said when a push stops before any write: the item's link names a
 *  category missing from the budget app. */
export function orphanedLinkRefusal(service: string, itemName?: string) {
  const item = itemName === undefined ? "An item" : `"${itemName}"`;
  return `${item} is linked to a category that no longer exists in ${service}. Link it again in Settings → Integrations.`;
}

/** Display label for a budget API service, so sync toasts name the connected
 *  provider. */
export function budgetApiServiceLabel(
  service: string | null | undefined,
): string {
  if (isBudgetApiService(service)) return BUDGET_SERVICES[service].label;
  if (service === "simplefin") return "SimpleFIN";
  return "the budget API";
}

/** Said when a sync needs a budget app and none is chosen. */
export const NO_BUDGET_APP_REFUSAL =
  "No budget app is chosen for sync. Choose one in Settings → Integrations.";

/** Said when a budget item or savings goal has no category linked in the
 *  budget app. */
export function notLinkedRefusal(
  what: "budget item" | "savings goal",
  service: string,
): string {
  return `This ${what} isn't linked to any ${budgetApiServiceLabel(service)} category. Link it first.`;
}

/** Said when a budget item or savings goal is linked to a category whose name
 *  Ledgr has not saved, so there is no name to copy. */
export function linkNameMissingRefusal(
  what: "budget item" | "savings goal",
  service: string,
): string {
  return `This ${what} is linked to a ${budgetApiServiceLabel(service)} category, but Ledgr has no name saved for it. Link it again to save the name.`;
}

/** A pull refused before Ledgr holds the budget app's current month. */
export function noSyncedMonthRefusal(service: string): string {
  return `Ledgr has no copy of this month from ${budgetApiServiceLabel(service)} yet. Run Sync first.`;
}

/** Said when Create Asset is refused only for problems the saved account
 *  mappings already have; `issues` are the save checks' sentences. */
export function savedMappingsRefusal(issues: string): string {
  return `Your saved mappings already break a save rule, so no asset is created: ${issues}. Fix them under Tracking Account Mappings first.`;
}

/** Said when a budget app is chosen, tested or synced with no saved credentials. */
export function noConnectionRefusal(service: string): string {
  return `No ${budgetApiServiceLabel(service)} connection is set up. Save its credentials in Settings → Integrations first.`;
}
