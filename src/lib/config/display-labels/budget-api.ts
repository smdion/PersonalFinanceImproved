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

/** Display label for a budget API service, so sync toasts name the connected
 *  provider. */
export function budgetApiServiceLabel(
  service: string | null | undefined,
): string {
  if (isBudgetApiService(service)) return BUDGET_SERVICES[service].label;
  if (service === "simplefin") return "SimpleFIN";
  return "the budget API";
}
