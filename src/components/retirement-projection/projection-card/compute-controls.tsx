/** The toolbar's Compute zone: what gets run. */
import { ControlZone, ZoneSecondaryRow } from "../pill-btn";
import type { ProjectionState } from "../projection-table-types";
import { ScenarioPills } from "./compute-zone";
import { CoastFireCustomAge } from "./coast-fire-custom-age";
import { PersonViewPills } from "./person-view-pills";
import { SimulationSettings } from "./simulation-settings";

export function ComputeControls({
  state,
  result,
  engineSettings,
  people,
}: {
  state: ProjectionState;
  result: NonNullable<ProjectionState["result"]>;
  engineSettings: NonNullable<ProjectionState["engineSettings"]>;
  people: { id: number; name: string }[] | undefined;
}) {
  const {
    projectionMode,
    projectionView,
    setProjectionView,
    coastFireSimulationQuery,
    coastFireAge: deterministicCoastFireAge,
  } = state;
  const isSimulation = projectionMode === "monteCarlo";
  // Availability comes from the deterministic age, which always runs; the label prefers the
  // simulated age once loaded. A run that says "today" makes the two buttons one scenario.
  const coastFireSimulationData = coastFireSimulationQuery.data?.result;
  const coastFireAge =
    coastFireSimulationData?.status === "found"
      ? coastFireSimulationData.coastFireAge
      : coastFireSimulationData?.status === "already_coast"
        ? null
        : deterministicCoastFireAge;
  const coastFireAvailable = deterministicCoastFireAge != null;
  return (
    <ControlZone tone="compute" title="Compute" why="what gets run">
      <ScenarioPills
        coastFireAvailable={coastFireAvailable}
        ageLabel={state.ageLabel}
        coastFireAge={coastFireAge}
        sameAsToday={coastFireSimulationData?.status === "already_coast"}
        projectionView={projectionView}
        setProjectionView={setProjectionView}
      />
      {projectionView === "coastFireCustom" && (
        <CoastFireCustomAge
          state={state}
          result={result}
          engineSettings={engineSettings}
        />
      )}
      <ZoneSecondaryRow>
        <PersonViewPills state={state} people={people} />
        {isSimulation && <SimulationSettings state={state} />}
      </ZoneSecondaryRow>
    </ControlZone>
  );
}
