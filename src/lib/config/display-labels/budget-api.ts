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
