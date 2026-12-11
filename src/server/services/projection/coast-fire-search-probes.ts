/** The Simulation probes of Coast FIRE's age search (computeCoastFireSimulation in coast-fire.ts). */
import type {
  MonteCarloInput,
  MonteCarloResult,
} from "@/lib/pure/simulation/monte-carlo.types";
import {
  runMonteCarloOffThread,
  type RunOptions,
} from "@/server/services/simulation/monte-carlo-worker-client";
import {
  buildCoastFireProfileSwitches,
  simulatedCoastFireMaxFailures,
  simulatedCoastFirePasses,
} from "@/lib/pure/retirement/coast-fire";

/**
 * One search's probes: each stops contributions and match from its age on. Every probe draws
 * `base`'s returns (one seed), so a probe is a function of its age and each age runs once.
 */
export function coastFireProbes(
  base: MonteCarloInput,
  options: RunOptions,
  threshold: number,
) {
  let count = 0;
  const runs = new Map<number, Promise<MonteCarloResult>>();
  const probeInput = (coastAge: number) => ({
    ...base,
    engineInput: {
      ...base.engineInput,
      profileSwitches: buildCoastFireProfileSwitches(
        base.engineInput,
        coastAge,
      ),
    },
  });
  /** The whole run at `coastAge`: its figures are shown. */
  const probeSimulation = (coastAge: number) => {
    const known = runs.get(coastAge);
    if (known) return known;
    count += 1;
    const run = runMonteCarloOffThread(probeInput(coastAge), options);
    runs.set(coastAge, run);
    return run;
  };
  const passes = (run: MonteCarloResult) =>
    simulatedCoastFirePasses(run, threshold);
  // A search probe only passes or fails, so it stops once more trials fail than a pass allows.
  // A passing one ran whole: the found age's figures reuse it.
  const maxFailures = simulatedCoastFireMaxFailures(base.numTrials, threshold);
  const probeAt = async (coastAge: number) => {
    const known = runs.get(coastAge);
    if (known) return passes(await known);
    count += 1;
    const run = await runMonteCarloOffThread(probeInput(coastAge), {
      ...options,
      maxFailures,
    });
    if (run) runs.set(coastAge, Promise.resolve(run));
    return run !== null && passes(run);
  };
  return { probeSimulation, passes, probeAt, count: () => count };
}
