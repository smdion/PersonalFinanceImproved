import type { ReportCoastFire } from "@/lib/pure/advice/report/executive-summary";
import type { ProjectionState } from "../projection-table-types";

/** Coast FIRE's answers as the Retirement card has them, for the advisor report. */
export function reportCoastFire(state: ProjectionState): ReportCoastFire {
  return {
    baseline: state.coastFireQuery.data?.result,
    simulated: state.coastFireSimulationQuery.data?.result,
    ageLabel: state.ageLabel,
  };
}
