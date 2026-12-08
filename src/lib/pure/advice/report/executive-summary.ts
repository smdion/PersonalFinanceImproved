/** Advisor report executive summary: plan verdict, key numbers and a short narrative.
 *  Pure, with all formatting decided here. */
import {
  assessPlan,
  describePlanFailure,
} from "@/lib/pure/retirement/plan-outcome";
import type { ProjectionResult } from "@/lib/pure/engine/types/index";
import type { MonteCarloResult } from "@/lib/pure/simulation/monte-carlo.types";
import { SIMULATION_CONFIDENCE_THRESHOLD } from "@/lib/constants";
import { formatCurrency, formatSuccessPercent } from "@/lib/utils/format";
import {
  coastFireHeadline,
  type BaselineAnswer,
  type SimulatedAnswer,
} from "@/lib/pure/retirement/coast-fire-headline";
import { coastFireSentence } from "@/lib/pure/retirement/coast-fire-sentence";
import type { ReportExecutiveSummary, ReportVerdict } from "./types";

/** Coast FIRE's answers as the Retirement card has them: Baseline's, and the Simulation's once
 *  it has run; `ageLabel` words an age as its year and whose age it is. */
export type ReportCoastFire = {
  baseline: BaselineAnswer | null | undefined;
  simulated: SimulatedAnswer | null | undefined;
  ageLabel: (age: number) => string;
};

/** Below the one Simulation bar the plan "needs attention" even when the deterministic run
 *  never depletes. */
export function buildVerdict(
  projectionResult: ProjectionResult,
  mcResult: MonteCarloResult,
): ReportVerdict {
  const deterministicOnTrack = assessPlan(projectionResult).succeeded;
  const simulationOnTrack =
    mcResult.successRate >= SIMULATION_CONFIDENCE_THRESHOLD;
  const onTrack = deterministicOnTrack && simulationOnTrack;
  return {
    onTrack,
    headline: onTrack
      ? "Your projection is on track"
      : "Your projection needs attention",
  };
}

export function buildExecutiveSummary(
  projectionResult: ProjectionResult,
  mcResult: MonteCarloResult,
  opts: { coastFire?: ReportCoastFire },
): ReportExecutiveSummary {
  const verdict = buildVerdict(projectionResult, mcResult);
  const outcome = assessPlan(projectionResult);

  const successPercent = formatSuccessPercent(mcResult.successRate);
  const sustainablePV = formatCurrency(
    mcResult.distributions.sustainableWithdrawalPV.median,
  );

  const keyNumbers: { label: string; value: string }[] = [
    { label: "Simulation success rate", value: successPercent },
    {
      label: "Sustainable annual spending (today's dollars)",
      value: sustainablePV,
    },
  ];

  if (!outcome.succeeded) {
    keyNumbers.push({
      label:
        outcome.failureReason === "depleted"
          ? "Year retirement money runs out"
          : "Year the projection first falls short",
      value: String(outcome.failureYear),
    });
  }

  let narrative: string;
  if (verdict.onTrack) {
    narrative =
      `Based on your current savings and Retirement budget, your simulation succeeds ${successPercent} of the time — ` +
      `your retirement money is not projected to run out in the deterministic projection, and a sustainable annual ` +
      `spending level of about ${sustainablePV} (in today's dollars) holds up across most of the market ` +
      `conditions this report tested.`;
  } else if (!outcome.succeeded) {
    narrative =
      `Your simulation succeeds ${successPercent} of the time. In the deterministic projection — a single, ` +
      `middle-of-the-road path — your projection ${describePlanFailure(outcome)}. ` +
      `This is worth addressing before you rely on this projection.`;
  } else {
    narrative =
      `Your deterministic projection funds every retirement year, but your simulation only succeeds ` +
      `${successPercent} of the time — meaning a meaningful share of the market conditions this report tested ` +
      `end less favorably than the single deterministic path shown elsewhere in this report. Worth a closer look.`;
  }

  const coastFire = opts.coastFire;
  const coastFireLine =
    coastFire && (coastFire.baseline || coastFire.simulated)
      ? `${coastFireSentence(
          coastFireHeadline(
            coastFire.baseline ?? undefined,
            coastFire.simulated ?? undefined,
          ),
          coastFire.ageLabel,
        )}.`
      : undefined;

  return {
    verdict,
    narrative,
    keyNumbers,
    coastFireLine,
  };
}
