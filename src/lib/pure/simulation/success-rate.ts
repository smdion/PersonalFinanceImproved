import { safeDivide } from "../../utils/math";

/** Success rate: the share of a run's trials the plan judge passes (assessPlan). */
export function simulationSuccessRate(
  successes: number,
  numTrials: number,
): number {
  return safeDivide(successes, numTrials, 0);
}
