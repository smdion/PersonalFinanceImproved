import { SIMULATION_STRATEGY_STABILITY_GAP_ALERT_THRESHOLD } from "@/lib/constants";
import type { MonteCarloResult } from "./monte-carlo.types";

/** About the share of trials whose money lasts yet cut a year below 75% of the strategy's own
 *  baseline: Portfolio Survival less "vs strategy" (a failed trial reads unstable). A note, not
 *  a verdict: `alert` past SIMULATION_STRATEGY_STABILITY_GAP_ALERT_THRESHOLD. */
export function strategyStabilityGap(
  result: Pick<MonteCarloResult, "successRate" | "spendingStabilityRate">,
) {
  const share = result.successRate - result.spendingStabilityRate;
  return {
    share,
    alert: share > SIMULATION_STRATEGY_STABILITY_GAP_ALERT_THRESHOLD,
  };
}
