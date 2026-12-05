/** Whether the page's fixed-return line is the Simulation's own, and the note
 *  that names its rate. */
import { BASELINE_RATE_NOTE } from "@/lib/config/display-labels";

/** The Retirement page's projection views. */
export type ProjectionView =
  | "baseline"
  | "coastFire"
  | "coastFireToday"
  | "coastFireCustom"
  | "rateSeeded";

/** The views that read their line from their own Simulation run: Coast FIRE
 *  (each variant) and Rate-Seeded. */
const SIMULATION_LINE_VIEWS: ReadonlySet<ProjectionView> = new Set([
  "coastFire",
  "coastFireToday",
  "coastFireCustom",
  "rateSeeded",
]);

/** True (and the run is there) when the shown line is the view's own Simulation
 *  line, at the mix's median rate; otherwise it is the main projection at the
 *  stored return rates. The page's line, its chart and the hero read this. */
export function showsSimulationLine<Run extends object>(
  projectionView: ProjectionView,
  altResult: Run | null | undefined,
): altResult is Run {
  return SIMULATION_LINE_VIEWS.has(projectionView) && !!altResult;
}

/** The hero's note on what rate its baseline compounds at. */
export function baselineRateNote(
  projectionView: ProjectionView,
  altResult: object | null | undefined,
): string {
  return showsSimulationLine(projectionView, altResult)
    ? BASELINE_RATE_NOTE.simulationLine
    : BASELINE_RATE_NOTE.storedRates;
}
