/** The notes a projection without account rows shows: Simple tax mode's own
 *  wording when the run shown is a Simple-mode Simulation's, else that no
 *  accounts are entered yet. */
import type { ProjectionState } from "./projection-table-types";

export const NO_ACCOUNTS_NOTE =
  "No accounts are entered yet, so this shows totals only. Add your accounts on the Portfolio page to see each one.";

const SIMPLE_MODE_NOTES = {
  table:
    "This scenario uses Simple tax mode, which doesn't track individual accounts — the Balance column below is your real total, but a Traditional/Roth/HSA/After-tax breakdown isn't available. Switch to Advanced tax mode to see your real account split.",
  personView:
    "Per-person breakdown isn't available for this scenario — it uses Simple tax mode, which doesn't track individual accounts. Switch to Advanced tax mode or view Joint totals.",
  balanceBars:
    "Not available for this scenario — Simple tax mode doesn't track individual accounts, so there's no per-account breakdown to show as bars. Switch to Advanced tax mode to use this.",
} as const;

/** A site's note for a run with no account rows. Only the Rate-Seeded view
 *  shows a Simulation's run in the user's tax mode; Coast FIRE's are
 *  Advanced. */
export function noRowsNote(
  state: Pick<ProjectionState, "projectionView" | "simulationTaxMode">,
  site: keyof typeof SIMPLE_MODE_NOTES,
): string {
  const simpleRun =
    state.projectionView === "rateSeeded" &&
    state.simulationTaxMode === "simple";
  return simpleRun ? SIMPLE_MODE_NOTES[site] : NO_ACCOUNTS_NOTE;
}
