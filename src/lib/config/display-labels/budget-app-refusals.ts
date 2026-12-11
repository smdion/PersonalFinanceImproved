// Budget app refusals: a sync stopped by a step to take first, worded for its reader.

import { remedyText, type CanTake, type Remedy } from "./remedy";
import { budgetApiServiceLabel, type LinkedItemKind } from "./budget-api";

/** A budget item or savings goal whose link a push read. */
export type LinkedItem = { name: string; kind: LinkedItemKind };

/** Each kind is linked again on its own page, behind that page's permission
 *  (`budget.linkToApi`; `savings.unlinkGoalFromApi`, then `linkGoalToApi`:
 *  a linked goal's menu offers only Unlink). */
const LINK_AGAIN_ON_PAGE: Record<LinkedItemKind, Remedy> = {
  "budget item": {
    gate: "budget",
    how: "Link it again on the Budget page.",
    what: "link it again on the Budget page",
  },
  "savings goal": {
    gate: "savings",
    how: "Unlink it on the Savings page. Then link it again.",
    what: "unlink it on the Savings page and link it again",
  },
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

/** The fact a client raises when a link names a category missing from the
 *  budget app; the push that read the link names the item and its remedy. */
export function orphanedLinkFact(service: string, subject: string) {
  return `${subject} is linked to a category that no longer exists in ${service}.`;
}

/** Said when a push stops before any write on an orphaned link. */
export function orphanedLinkRefusal(
  service: string,
  canTake: CanTake,
  item: LinkedItem,
) {
  const remedy = remedyText(LINK_AGAIN_ON_PAGE[item.kind], canTake);
  return `${orphanedLinkFact(service, `"${item.name}"`)} ${remedy}`;
}

/** Said when a sync needs a budget app and none is chosen. */
export const noBudgetAppRefusal = (canTake: CanTake) =>
  `No budget app is chosen for sync. ${remedyText(CHOOSE_BUDGET_APP, canTake)}`;

/** Said when a budget app is chosen, tested or synced with no saved credentials. */
export function noConnectionRefusal(service: string, canTake: CanTake) {
  return `No ${budgetApiServiceLabel(service)} connection is set up. ${remedyText(SAVE_CREDENTIALS, canTake)}`;
}
