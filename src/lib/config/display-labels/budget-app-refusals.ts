// Budget app refusals: a sync stopped by a step only an admin can take, in Settings → Integrations.

import type { CanTake } from "./remedy";
import { budgetApiServiceLabel } from "./budget-api";

/** A reader past no gate: the wording for a refusal no one reads yet (a
 *  client's own error, before a sync retells it), true for every reader. */
export const NO_READER: CanTake = () => false;

/** Said when a push stops before any write: the item's link names a
 *  category missing from the budget app. `_canTake` is the reader. */
export function orphanedLinkRefusal(
  service: string,
  _canTake: CanTake,
  itemName?: string,
) {
  const item = itemName === undefined ? "An item" : `"${itemName}"`;
  return `${item} is linked to a category that no longer exists in ${service}. Link it again in Settings → Integrations.`;
}

/** Said when a sync needs a budget app and none is chosen. */
export const noBudgetAppRefusal = (_canTake: CanTake) =>
  "No budget app is chosen for sync. Choose one in Settings → Integrations.";

/** Said when a budget app is chosen, tested or synced with no saved credentials. */
export function noConnectionRefusal(service: string, _canTake: CanTake) {
  return `No ${budgetApiServiceLabel(service)} connection is set up. Save its credentials in Settings → Integrations first.`;
}
