import { SIMULATION_CONFIDENCE_THRESHOLD } from "@/lib/constants";

/** A lever is recommended only when it moves a rate by more than 2 points. */
export const MEANINGFUL_CHANGE = 0.02;

/** A lever's run: its Portfolio Survival, that rate's change, and the "vs budget" change. */
type LeverResult = {
  successRate: number;
  successDelta: number;
  stabilityDelta: number;
};

const SAME = 1e-9;

/** The strategy advisor's top 3 levers, by Portfolio Survival, then "vs budget". A lever is
 *  kept when it raises survival meaningfully, or raises "vs budget" meaningfully while its
 *  run still clears the one Simulation bar. */
export function rankStrategyLevers<T extends LeverResult>(results: T[]): T[] {
  const meaningful = (delta: number) => delta > MEANINGFUL_CHANGE + SAME;
  return results
    .filter(
      (r) =>
        meaningful(r.successDelta) ||
        (r.successRate >= SIMULATION_CONFIDENCE_THRESHOLD &&
          meaningful(r.stabilityDelta)),
    )
    .sort((a, b) => {
      const survival = b.successDelta - a.successDelta;
      return Math.abs(survival) > SAME
        ? survival
        : b.stabilityDelta - a.stabilityDelta;
    })
    .slice(0, 3);
}
