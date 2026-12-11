/** How the Simulation worker pool (monte-carlo-worker-client.ts) cuts a run into trial blocks. */
import type { TrialRange } from "@/lib/pure/simulation/monte-carlo.types";
import { trialChunks } from "@/lib/pure/simulation/trial-chunks";

/** Most trials in one block: a run is cut into blocks in trial order, and an idle worker takes
 *  the next block of the most urgent run, so a new urgent run waits for one block at most. */
const BLOCK_TRIALS = 100;

/** A count a run's figures are shown at on the way: the blocks before it cover its first `trials`. */
export type Checkpoint = { trials: number; blocks: number };

/** The counts below `numTrials` a run's partial results are taken at: 200, 500, 1,000, 2,000, 5,000… */
function checkpointTrials(numTrials: number): number[] {
  const counts: number[] = [];
  for (let scale = 100; ; scale *= 10) {
    for (const step of [2, 5, 10]) {
      if (step * scale >= numTrials) return counts;
      counts.push(step * scale);
    }
  }
}

/** A run's blocks: cut at each checkpoint, then each stretch between two in rounds of one block
 *  per worker of at most BLOCK_TRIALS trials, so a run alone in the queue keeps every worker busy. */
export function trialBlocks(numTrials: number, workers: number) {
  const ranges: TrialRange[] = [];
  const checkpoints: Checkpoint[] = [];
  let from = 0;
  for (const to of [...checkpointTrials(numTrials), numTrials]) {
    const rounds = Math.ceil((to - from) / BLOCK_TRIALS / workers);
    for (const block of trialChunks(to - from, rounds * workers))
      ranges.push({ from: from + block.from, to: from + block.to });
    if (to < numTrials) checkpoints.push({ trials: to, blocks: ranges.length });
    from = to;
  }
  return { ranges, checkpoints };
}
