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

/** True when the view reads its own Simulation run, never the main run: the
 *  hero's figures stay empty until that run is here. */
function readsOwnSimulation(projectionView: ProjectionView): boolean {
  return SIMULATION_LINE_VIEWS.has(projectionView);
}

/** True (and the run is there) when the shown line is the view's own Simulation
 *  line, at the mix's median rate; otherwise it is the main projection at the
 *  stored return rates. The page's line, its chart and the hero read this. */
export function showsSimulationLine<Run extends object>(
  projectionView: ProjectionView,
  altResult: Run | null | undefined,
): altResult is Run {
  return readsOwnSimulation(projectionView) && !!altResult;
}

/** A view's Simulation run for the hero (`run`, with its `inputs`) and the chart (`chartRun`,
 *  and whether it is the prefetch preview). */
type ViewSimulation<Run, Inputs> = {
  run: Run | null;
  chartRun: Run | null;
  chartRunIsPreview: boolean;
  inputs: Inputs | undefined;
};

/** The Simulation run a view shows, picked once for the hero and the chart. A view that reads
 *  its own run shows only that run, never a preview: none until it is here, never the main run.
 *  The baseline view shows the main run, the chart's with the prefetch. */
export function viewSimulation<Run, Inputs>(
  projectionView: ProjectionView,
  own: { run: Run | null | undefined; inputs: Inputs | undefined },
  main: ViewSimulation<Run, Inputs>,
): ViewSimulation<Run, Inputs> {
  if (!readsOwnSimulation(projectionView)) return main;
  const run = own.run ?? null;
  return { run, chartRun: run, chartRunIsPreview: false, inputs: own.inputs };
}

/** True while a Coast FIRE view waits for its Simulation run (not started, or running): the
 *  chart shows the run in progress, never a line the run will replace. A failed run waits no
 *  more, nor does an engine run that ended in failure, after which the run never starts. */
export function coastFireRunPending(
  projectionView: ProjectionView,
  run: { data?: unknown; isFetching: boolean; isError: boolean },
  engine: { isError: boolean; isFetching: boolean },
): boolean {
  return (
    (projectionView === "coastFire" || projectionView === "coastFireToday") &&
    !run.isError &&
    !(engine.isError && !engine.isFetching) &&
    (run.isFetching || run.data === undefined)
  );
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
