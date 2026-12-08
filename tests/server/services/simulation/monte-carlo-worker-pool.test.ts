/**
 * The Simulation worker pool (monte-carlo-worker-client.ts) on the bundled worker, with the CPU
 * count forced: a run splits across one worker per CPU and returns the one-worker result exactly;
 * progress, a dying worker and a run that can't start behave as for one worker.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import type { Worker } from "node:worker_threads";
import { calculateMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import { SIMULATION_NOT_CONFIGURED_MESSAGE } from "@/lib/pure/simulation/not-configured";
import { SIMULATION_WORKER_IDLE_MS } from "@/lib/constants";
import {
  makeMCInput,
  makeTrinityInput,
} from "../../../benchmarks/benchmark-helpers";

const pool = vi.hoisted(() => ({
  cpus: 1,
  workers: [] as Worker[],
  terminated: [] as Worker[],
}));

vi.mock("node:os", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:os")>();
  const availableParallelism = () => pool.cpus;
  return {
    ...actual,
    default: { ...actual, availableParallelism },
    availableParallelism,
  };
});

vi.mock("node:worker_threads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:worker_threads")>();
  class CountedWorker extends actual.Worker {
    constructor(...args: ConstructorParameters<typeof actual.Worker>) {
      super(...args);
      pool.workers.push(this);
    }
    override terminate() {
      pool.terminated.push(this);
      return super.terminate();
    }
  }
  return {
    ...actual,
    default: { ...actual, Worker: CountedWorker },
    Worker: CountedWorker,
  };
});

/** A fresh client module (it reads the pool size once) on `cpus` CPUs. */
async function clientWith(cpus: number) {
  pool.cpus = cpus;
  pool.workers = [];
  pool.terminated = [];
  vi.resetModules();
  return import("@/server/services/simulation/monte-carlo-worker-client");
}

const withoutTime = <T extends { computeTimeMs: number }>(result: T) => ({
  ...result,
  computeTimeMs: 0,
});

afterEach(async () => {
  await Promise.all(pool.workers.map((worker) => worker.terminate()));
});

describe("monte-carlo worker pool", () => {
  const input = makeMCInput(makeTrinityInput(), {
    numTrials: 200,
    seed: 42,
    inflationRisk: { meanRate: 0.03, stdDev: 0.01 },
  });
  const single = calculateMonteCarlo(input);

  it.each([1, 2, 4])(
    "on %i CPUs, runs one worker per CPU and returns the one-run result exactly",
    async (cpus) => {
      const { runMonteCarloOffThread } = await clientWith(cpus);
      const result = await runMonteCarloOffThread(input);
      expect(pool.workers).toHaveLength(cpus);
      expect(withoutTime(result)).toStrictEqual(withoutTime(single));
    },
    30000,
  );

  it("reports the ranges' progress summed to the run's trial count", async () => {
    const { runMonteCarloOffThread, getMonteCarloProgress } =
      await clientWith(4);
    const runId = "pool-progress-run";
    const promise = runMonteCarloOffThread({ ...input, numTrials: 400 }, runId);
    const seen: number[] = [];
    let settled = false;
    void promise.finally(() => (settled = true));
    while (!settled) {
      const progress = getMonteCarloProgress(runId);
      if (progress && progress.total === 400) seen.push(progress.done);
      await new Promise((r) => setTimeout(r, 10));
    }
    await promise;
    expect(seen.some((done) => done > 100)).toBe(true);
    expect(seen.every((done) => done <= 400)).toBe(true);
    expect(getMonteCarloProgress(runId)).toBeNull();
  }, 30000);

  it("fails the run when a worker dies mid-run, then runs the next one on a fresh worker", async () => {
    const { runMonteCarloOffThread, getMonteCarloProgress } =
      await clientWith(2);
    const runId = "pool-crash-run";
    const outcome = runMonteCarloOffThread(
      { ...input, numTrials: 2000 },
      runId,
    ).then(
      () => null,
      (err: Error) => err,
    );
    while ((getMonteCarloProgress(runId)?.done ?? 0) === 0) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await pool.workers[0]!.terminate();
    expect((await outcome)?.message).toMatch(/stopped unexpectedly/);

    const result = await runMonteCarloOffThread(input);
    expect(withoutTime(result)).toStrictEqual(withoutTime(single));
  }, 60000);

  it("stops a worker idle for the idle time, never one with a range, and respawns on the next run", async () => {
    // docs/OPS.md states the idle time: 15 minutes.
    expect(SIMULATION_WORKER_IDLE_MS).toBe(15 * 60 * 1000);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { runMonteCarloOffThread } = await clientWith(2);
      await runMonteCarloOffThread(input);
      vi.advanceTimersByTime(SIMULATION_WORKER_IDLE_MS - 1);
      expect(pool.terminated).toHaveLength(0);

      // A range given to an idle worker cancels its pending stop.
      const busy = runMonteCarloOffThread(input);
      vi.advanceTimersByTime(SIMULATION_WORKER_IDLE_MS * 10);
      expect(withoutTime(await busy)).toStrictEqual(withoutTime(single));
      expect(pool.terminated).toHaveLength(0);
      expect(pool.workers).toHaveLength(2);

      vi.advanceTimersByTime(SIMULATION_WORKER_IDLE_MS);
      expect(pool.terminated).toHaveLength(2);

      const result = await runMonteCarloOffThread(input);
      expect(pool.workers).toHaveLength(4);
      expect(withoutTime(result)).toStrictEqual(withoutTime(single));
    } finally {
      vi.useRealTimers();
    }
  }, 30000);

  it("rejects a run that can't start with its reason", async () => {
    const { runMonteCarloOffThread } = await clientWith(4);
    await expect(
      runMonteCarloOffThread({ ...input, assetClasses: [] }),
    ).rejects.toThrow(SIMULATION_NOT_CONFIGURED_MESSAGE.no_asset_classes);
  }, 30000);
});
