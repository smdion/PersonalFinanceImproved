// Budget API labels: the connected provider's name in sync messages.

import { BUDGET_SERVICES, isBudgetApiService } from "../budget-apps";

/** Display label for a budget API service, so sync toasts name the connected
 *  provider. */
export function budgetApiServiceLabel(
  service: string | null | undefined,
): string {
  if (isBudgetApiService(service)) return BUDGET_SERVICES[service].label;
  if (service === "simplefin") return "SimpleFIN";
  return "the budget API";
}

/** A synced category with no name in the budget app's list or its
 *  transactions. */
export const UNNAMED_CATEGORY_LABEL = "Unnamed category";

/** What can be linked to a budget app's category. */
export type LinkedItemKind = "budget item" | "savings goal";

/** Said when a budget item or savings goal has no category linked in the
 *  budget app. */
export function notLinkedRefusal(
  what: LinkedItemKind,
  service: string,
): string {
  return `This ${what} isn't linked to any ${budgetApiServiceLabel(service)} category. Link it first.`;
}

/** Said when a budget item or savings goal is linked to a category whose name
 *  Ledgr has not saved, so there is no name to copy. */
export function linkNameMissingRefusal(
  what: LinkedItemKind,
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
