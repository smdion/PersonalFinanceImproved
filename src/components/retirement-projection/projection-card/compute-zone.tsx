import { HelpTip } from "@/components/ui/help-tip";
import {
  COAST_FIRE_RUN_LABELS,
  scenarioHelpLines,
  type CoastFireScenarioRun,
} from "@/lib/config/display-labels/coast-fire-run";
import { PillBtn, LabeledPillGroup } from "../pill-btn";
import type { ProjectionState } from "../projection-table-types";

export function ScenarioPills({
  coastFireAvailable,
  ageLabel,
  coastFireRun,
  projectionView,
  setProjectionView,
}: {
  coastFireAvailable: boolean;
  ageLabel: ProjectionState["ageLabel"];
  coastFireRun: CoastFireScenarioRun;
  projectionView: ProjectionState["projectionView"];
  setProjectionView: ProjectionState["setProjectionView"];
}) {
  return (
    <LabeledPillGroup
      label="Scenario"
      size="lg"
      helpTip={
        <HelpTip maxWidth={380} lines={scenarioHelpLines(coastFireAvailable)} />
      }
    >
      <PillBtn
        size="lg"
        tone="compute"
        active={projectionView === "baseline"}
        onClick={() => setProjectionView("baseline")}
        label="Baseline"
      />
      <PillBtn
        size="lg"
        tone="compute"
        active={projectionView === "coastFire"}
        onClick={() => setProjectionView("coastFire")}
        label={COAST_FIRE_RUN_LABELS.scenario(coastFireRun, ageLabel)}
        disabled={!coastFireAvailable}
      />
      <PillBtn
        size="lg"
        tone="compute"
        active={projectionView === "coastFireToday"}
        onClick={() => setProjectionView("coastFireToday")}
        label="Coast FIRE (Today)"
        disabled={!coastFireAvailable || coastFireRun === "today"}
        title={
          coastFireRun === "today"
            ? COAST_FIRE_RUN_LABELS.todaySameScenario
            : undefined
        }
      />
      <PillBtn
        size="lg"
        tone="compute"
        active={projectionView === "coastFireCustom"}
        onClick={() => setProjectionView("coastFireCustom")}
        label="Coast FIRE (Custom)"
      />
      <PillBtn
        size="lg"
        tone="compute"
        active={projectionView === "rateSeeded"}
        onClick={() => setProjectionView("rateSeeded")}
        label="Initial Rate"
      />
    </LabeledPillGroup>
  );
}
