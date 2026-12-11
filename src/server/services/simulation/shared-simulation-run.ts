/**
 * The page's Simulation run, once per input at a time: an identical request arriving while it runs
 * waits on the same run, each caller can stop waiting on its own, and the run's trials stop once no
 * caller waits. A finished run is written to the projection cache.
 */
import type { Db } from "@/lib/db";
import type {
  MonteCarloInput,
  MonteCarloResult,
} from "@/lib/pure/simulation/monte-carlo.types";
import {
  callerLeft,
  runMonteCarloOffThread,
} from "@/server/services/simulation/monte-carlo-worker-client";
import {
  generateSeed,
  writeProjectionCache,
} from "@/server/services/projection/projection-cache";
import { writeStamp } from "@/lib/utils/clock";

type PageRun = { result: MonteCarloResult; usedSeed: number; computedAt: Date };
type SharedRun = {
  promise: Promise<PageRun>;
  waiting: number;
  controller: AbortController;
};

/** Runs in flight, by projection-cache key. */
const running = new Map<string, SharedRun>();

function startShared(
  key: string,
  start: (signal: AbortSignal) => Promise<PageRun>,
) {
  const controller = new AbortController();
  const shared = { promise: start(controller.signal), waiting: 0, controller };
  running.set(key, shared);
  const done = () => {
    if (running.get(key) === shared) running.delete(key);
  };
  shared.promise.then(done, done);
  return shared;
}

/** Waits on `shared` until it settles or `signal` aborts; the last caller to leave cancels it. */
function wait(key: string, shared: SharedRun, signal: AbortSignal | undefined) {
  shared.waiting += 1;
  return new Promise<PageRun>((resolve, reject) => {
    const leave = () => {
      shared.waiting -= 1;
      if (shared.waiting === 0) {
        if (running.get(key) === shared) running.delete(key);
        shared.controller.abort(signal?.reason);
      }
      reject(callerLeft(signal?.reason));
    };
    if (signal?.aborted) return leave();
    signal?.addEventListener("abort", leave, { once: true });
    const detach = () => signal?.removeEventListener("abort", leave);
    shared.promise.then(
      (run) => (detach(), resolve(run)),
      (err: unknown) => (detach(), reject(err)),
    );
  });
}

/**
 * Runs `input` on the pool as the page's Simulation (a new seed unless it gives one) and caches it
 * under `inputHash`. Without `forceRefresh`, a run already going for `inputHash` is joined instead.
 */
export async function runPageSimulation(
  ctx: { db: Db; signal?: AbortSignal },
  inputHash: string,
  input: Omit<MonteCarloInput, "seed"> & { seed: number | undefined },
  options: { runId?: string; forceRefresh?: boolean },
): Promise<PageRun> {
  const start = async (signal: AbortSignal | undefined) => {
    const usedSeed = input.seed ?? generateSeed();
    const result = await runMonteCarloOffThread(
      { ...input, seed: usedSeed },
      { priority: "page", runId: options.runId, signal },
    );
    return { result, usedSeed, computedAt: writeStamp() };
  };
  // A forced run asks for a new seed on purpose, so it never joins another.
  const run = options.forceRefresh
    ? await start(ctx.signal)
    : await wait(
        inputHash,
        running.get(inputHash) ?? startShared(inputHash, start),
        ctx.signal,
      );
  // Each caller writes through its own db: a demo request's db ends with that request.
  await writeProjectionCache(ctx.db, inputHash, run.result, run.usedSeed);
  return run;
}
