// Budget app refusals: a sync stopped by a step only an admin can take, in Settings → Integrations.

import { remedyText, type CanTake, type Remedy } from "./remedy";
import { budgetApiServiceLabel } from "./budget-api";

/** A reader who passes no gate: a refusal raised before its reader is known
 *  names who can take the step, which reads true for anyone. */
export const NO_READER: CanTake = () => false;

/** Linking an item to a category again: the Integrations page is admin only. */
const LINK_AGAIN: Remedy = {
  gate: "admin",
  how: "Link it again in Settings → Integrations.",
  what: "link it again in Settings → Integrations",
};

/** Choosing the budget app (`sync.setActiveBudgetApi`, admin only). */
const CHOOSE_BUDGET_APP: Remedy = {
  gate: "admin",
  how: "Choose one in Settings → Integrations.",
  what: "choose one in Settings → Integrations",
};

/** Saving a budget app's credentials (`sync.saveConnection`, admin only). */
const SAVE_CREDENTIALS: Remedy = {
  gate: "admin",
  how: "Save its credentials in Settings → Integrations first.",
  what: "save its credentials in Settings → Integrations",
};

/** Said when a push stops before any write: the item's link names a
 *  category missing from the budget app. */
export function orphanedLinkRefusal(
  service: string,
  canTake: CanTake,
  itemName?: string,
) {
  const item = itemName === undefined ? "An item" : `"${itemName}"`;
  return `${item} is linked to a category that no longer exists in ${service}. ${remedyText(LINK_AGAIN, canTake)}`;
}

/** Said when a sync needs a budget app and none is chosen. */
export const noBudgetAppRefusal = (canTake: CanTake) =>
  `No budget app is chosen for sync. ${remedyText(CHOOSE_BUDGET_APP, canTake)}`;

/** Said when a budget app is chosen, tested or synced with no saved credentials. */
export function noConnectionRefusal(service: string, canTake: CanTake) {
  return `No ${budgetApiServiceLabel(service)} connection is set up. ${remedyText(SAVE_CREDENTIALS, canTake)}`;
}
