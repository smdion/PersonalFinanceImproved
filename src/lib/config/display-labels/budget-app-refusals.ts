// Budget app and service refusals: a step to take first, worded for its reader.

import { remedyText, type CanTake, type Remedy } from "./remedy";
import { budgetApiServiceLabel, type LinkedItemKind } from "./budget-api";
import { isBudgetApiService, type BudgetApiService } from "../budget-apps";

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

/** Running a sync (`sync.syncAll`, behind the Sync permission). */
const RUN_SYNC: Remedy = {
  gate: "sync",
  how: "Run Sync first.",
  what: "run Sync",
};

/** Reconnecting a service: an admin saves every service's credentials in
 *  Settings → Integrations. */
const RECONNECT: Remedy = {
  gate: "admin",
  how: "Reconnect it in Settings → Integrations.",
  what: "reconnect it in Settings → Integrations",
};

/** A reader who passes no gate, where no reader is known (a scheduled run):
 *  the sentence names who can take the step. */
export const NO_READER: CanTake = () => false;

/** Said when a service rejects Ledgr's credentials. No reader is known
 *  where it is said, so it names who can reconnect. */
export function credentialsRefusedSentence(who: string) {
  return `${who} didn't accept Ledgr's credentials. ${remedyText(RECONNECT, NO_READER)}`;
}

/** A pull refused before Ledgr holds the budget app's current month. */
export function noSyncedMonthRefusal(service: string, canTake: CanTake) {
  return `Ledgr has no copy of this month from ${budgetApiServiceLabel(service)} yet. ${remedyText(RUN_SYNC, canTake)}`;
}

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

/** Saving a service's credentials again over ones Ledgr can't read. */
const SAVE_AGAIN: Remedy = {
  gate: "admin",
  how: "Saving it again in Settings → Integrations replaces it.",
  what: "save it again in Settings → Integrations",
};

/** What each service's saved credential is called, server and card alike;
 *  a budget app's is "<its label> credentials". */
const CREDENTIAL_NOUNS = {
  tiingo: "Tiingo key",
  sec: "SEC contact",
  simplefin: "SimpleFIN access URL",
};

/** A service with saved credentials (`CredentialService` in lib/db/shapes). */
export type CredentialNounService =
  keyof typeof CREDENTIAL_NOUNS | BudgetApiService;

/** Said where a service's saved credentials can't be read: Ledgr treats them
 *  as missing and writes nothing. */
export function unreadableCredentialsNote(
  service: CredentialNounService,
  canTake: CanTake,
) {
  const noun = isBudgetApiService(service)
    ? `${budgetApiServiceLabel(service)} credentials`
    : CREDENTIAL_NOUNS[service];
  return `Ledgr can't read the saved ${noun}: it isn't encrypted, it was saved under another ENCRYPTION_KEY, or a field is missing. Ledgr treats it as missing. ${remedyText(SAVE_AGAIN, canTake)}`;
}

/** Said when a budget app is chosen, tested or synced with no saved credentials. */
export function noConnectionRefusal(service: string, canTake: CanTake) {
  return `No ${budgetApiServiceLabel(service)} connection is set up. ${remedyText(SAVE_CREDENTIALS, canTake)}`;
}

/** Said when a budget app's credentials are needed and none can be read:
 *  none saved, or saved but unreadable. */
export function credentialsRefusal(
  service: BudgetApiService,
  status: "none" | "unreadable",
  canTake: CanTake,
) {
  return status === "none"
    ? noConnectionRefusal(service, canTake)
    : unreadableCredentialsNote(service, canTake);
}
