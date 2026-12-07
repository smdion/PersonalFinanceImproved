// Remedy labels: the step a note asks of its reader, worded for whoever reads it.

import type { Permission, StepGate } from "../permissions";

/** Each permission as an admin grants it on RBAC Groups. */
export const PERMISSION_LABELS: Record<Permission, string> = {
  scenario: "Plan",
  portfolio: "Portfolio",
  performance: "Performance",
  budget: "Budget",
  savings: "Savings",
  brokerage: "Brokerage",
  version: "Version",
  contributionProfile: "Contribution Profile",
  sync: "Sync",
};

/** A note's step and the gate on the procedure that takes it. `how` is the
 *  instruction for a reader past the gate; `what` (lowercase) names the step for anyone else. */
export type Remedy = { gate: StepGate; how: string; what: string };

/** Whether the reader passes a gate (`canTakeStep` in the user context). */
export type CanTake = (gate: StepGate) => boolean;

/** The remedy as its reader reads it: the step when they can take it, else who can. */
export function remedyText(remedy: Remedy, canTake: CanTake): string {
  if (canTake(remedy.gate)) return remedy.how;
  const who =
    remedy.gate === "admin"
      ? "An admin"
      : `Someone with the ${PERMISSION_LABELS[remedy.gate]} permission`;
  return `${who} can ${remedy.what}.`;
}
