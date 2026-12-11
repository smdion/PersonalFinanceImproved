/**
 * The Simulation worker pool (monte-carlo-worker-client.ts) on the bundled worker, with the CPU
 * count forced: a run splits into ordered blocks across one worker per CPU and returns the
 * one-worker result exactly; the most urgent run goes first, a cancelled run's blocks stop, and
 * the page's run shows each fixed count's result on its progress on the way.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import type { Worker } from "node:worker_threads";
import { calculateMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import { SIMULATION_NOT_CONFIGURED_MESSAGE } from "@/lib/pure/simulation/not-configured";
import { SIMULATION_WORKER_IDLE_MS } from "@/lib/constants";
import type {
  MonteCarloResult,
  TrialRange,
} from "@/lib/pure/simulation/monte-carlo.types";
import {
  makeMCInput,
  makeTrinityInput,
} from "../../../benchmarks/benchmark-helpers";

const pool = vi.hoisted(() => ({
  cpus: 1,
  workers: [] as Worker[],
  terminated: [] as Worker[],
  /** Each block posted to a worker, in order, by its run's seed. */
  posted: [] as { seed: number; range: TrialRange }[],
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
    override postMessage(message: {
      input: { seed: number };
      range: TrialRange;
    }) {
      pool.posted.push({ seed: message.input.seed, range: message.range });
      super.postMessage(message);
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
  pool.posted = [];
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
  const page = { priority: "page" } as const;

  it.each([1, 2, 4])(
    "on %i CPUs, runs one worker per CPU and returns the one-run result exactly",
    async (cpus) => {
      const { runMonteCarloOffThread } = await clientWith(cpus);
      const result = await runMonteCarloOffThread(input, page);
      expect(pool.workers).toHaveLength(cpus);
      expect(withoutTime(result)).toStrictEqual(withoutTime(single));
    },
    30000,
  );

  it("cuts a long run at its first-look counts, then into rounds of one block per worker, at most 100 trials each, handed out in trial order", async () => {
    const { runMonteCarloOffThread } = await clientWith(2);
    const long = { ...input, numTrials: 450 };
    const result = await runMonteCarloOffThread(long, page);
    expect(pool.posted.map((block) => block.range)).toStrictEqual([
      { from: 0, to: 100 },
      { from: 100, to: 200 },
      { from: 200, to: 262 },
      { from: 262, to: 325 },
      { from: 325, to: 387 },
      { from: 387, to: 450 },
    ]);
    expect(withoutTime(result)).toStrictEqual(
      withoutTime(calculateMonteCarlo(long)),
    );
  }, 30000);

  it("runs the page's run ahead of queued comparison and Coast FIRE blocks", async () => {
    const { runMonteCarloOffThread } = await clientWith(1);
    const finished: string[] = [];
    const run = (seed: number, priority: "page" | "comparison" | "coastFire") =>
      runMonteCarloOffThread({ ...input, seed }, { priority }).then(() =>
        finished.push(priority),
      );
    await Promise.all([
      run(1, "coastFire"),
      run(2, "comparison"),
      run(3, "page"),
    ]);
    expect(finished).toStrictEqual(["page", "comparison", "coastFire"]);
    // Coast FIRE's first block had started; every later block waited its turn.
    expect(pool.posted.map((block) => block.seed)).toStrictEqual([
      1, 3, 3, 2, 2, 1,
    ]);
  }, 30000);

  it("drops a cancelled run's blocks not yet started, and runs the next run", async () => {
    const { runMonteCarloOffThread } = await clientWith(1);
    const controller = new AbortController();
    const cancelled = runMonteCarloOffThread(
      { ...input, seed: 1, numTrials: 1000 },
      { ...page, signal: controller.signal },
    ).then(
      () => null,
      (reason: unknown) => reason,
    );
    const next = runMonteCarloOffThread({ ...input, seed: 2 }, page);
    controller.abort(new Error("stopped waiting"));
    expect(await cancelled).toMatchObject({
      code: "CLIENT_CLOSED_REQUEST",
      cause: new Error("stopped waiting"),
    });
    expect(withoutTime(await next)).toStrictEqual(
      withoutTime(calculateMonteCarlo({ ...input, seed: 2 })),
    );
    expect(pool.posted.filter((block) => block.seed === 1)).toHaveLength(1);
  }, 30000);

  it("never queues a run whose caller already stopped waiting", async () => {
    const { runMonteCarloOffThread } = await clientWith(1);
    const signal = AbortSignal.abort(new Error("gone"));
    await expect(
      runMonteCarloOffThread(input, { ...page, signal }),
    ).rejects.toMatchObject({ code: "CLIENT_CLOSED_REQUEST" });
    expect(pool.posted).toHaveLength(0);
  });

  it("reports the blocks' progress summed to the run's trial count", async () => {
    const { runMonteCarloOffThread, getMonteCarloProgress } =
      await clientWith(4);
    const runId = "pool-progress-run";
    const promise = runMonteCarloOffThread(
      { ...input, numTrials: 400 },
      { ...page, runId },
    );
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

  /** Each partial result seen on `runId`'s progress while the run goes, by its trial count. */
  async function partials(
    promise: Promise<unknown>,
    getProgress: (runId: string) => {
      partial?: { trials: number; result: MonteCarloResult };
    } | null,
    runId: string,
  ) {
    const seen = new Map<number, MonteCarloResult>();
    let settled = false;
    void promise.finally(() => (settled = true));
    while (!settled) {
      const partial = getProgress(runId)?.partial;
      if (partial) seen.set(partial.trials, partial.result);
      await new Promise((r) => setTimeout(r, 5));
    }
    await promise;
    return seen;
  }

  it("shows the page's run at 200 and 500 trials on its progress, each equal to a run of that many trials", async () => {
    const { runMonteCarloOffThread, getMonteCarloProgress } =
      await clientWith(4);
    const runId = "pool-partial-run";
    const long = { ...input, numTrials: 1000 };
    const promise = runMonteCarloOffThread(long, { ...page, runId });
    const seen = await partials(promise, getMonteCarloProgress, runId);
    expect(seen.size).toBeGreaterThan(0);
    for (const [trials, partial] of seen) {
      expect([200, 500]).toContain(trials);
      expect(withoutTime(partial)).toStrictEqual(
        withoutTime(calculateMonteCarlo({ ...long, numTrials: trials })),
      );
    }
    expect(withoutTime(await promise)).toStrictEqual(
      withoutTime(calculateMonteCarlo(long)),
    );
  }, 60000);

  it("shows no partial result for a run the page doesn't show", async () => {
    const { runMonteCarloOffThread, getMonteCarloProgress } =
      await clientWith(4);
    const runId = "pool-no-partial-run";
    const promise = runMonteCarloOffThread(
      { ...input, numTrials: 1000 },
      { priority: "coastFire", runId },
    );
    const seen = await partials(promise, getMonteCarloProgress, runId);
    expect(seen.size).toBe(0);
  }, 60000);

  it("fails the run when a worker dies mid-run, then runs the next one on a fresh worker", async () => {
    const { runMonteCarloOffThread, getMonteCarloProgress } =
      await clientWith(2);
    const runId = "pool-crash-run";
    const outcome = runMonteCarloOffThread(
      { ...input, numTrials: 2000 },
      { ...page, runId },
    ).then(
      () => null,
      (err: Error) => err,
    );
    while ((getMonteCarloProgress(runId)?.done ?? 0) === 0) {
      await new Promise((r) => setTimeout(r, 10));
    }
    await pool.workers[0]!.terminate();
    expect((await outcome)?.message).toMatch(/stopped unexpectedly/);

    const result = await runMonteCarloOffThread(input, page);
    expect(withoutTime(result)).toStrictEqual(withoutTime(single));
  }, 60000);

  it("stops a worker idle for the idle time, never one with a block, and respawns on the next run", async () => {
    // docs/OPS.md states the idle time: 15 minutes.
    expect(SIMULATION_WORKER_IDLE_MS).toBe(15 * 60 * 1000);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { runMonteCarloOffThread } = await clientWith(2);
      await runMonteCarloOffThread(input, page);
      vi.advanceTimersByTime(SIMULATION_WORKER_IDLE_MS - 1);
      expect(pool.terminated).toHaveLength(0);

      // A block given to an idle worker cancels its pending stop.
      const busy = runMonteCarloOffThread(input, page);
      vi.advanceTimersByTime(SIMULATION_WORKER_IDLE_MS * 10);
      expect(withoutTime(await busy)).toStrictEqual(withoutTime(single));
      expect(pool.terminated).toHaveLength(0);
      expect(pool.workers).toHaveLength(2);

      vi.advanceTimersByTime(SIMULATION_WORKER_IDLE_MS);
      expect(pool.terminated).toHaveLength(2);

      const result = await runMonteCarloOffThread(input, page);
      expect(pool.workers).toHaveLength(4);
      expect(withoutTime(result)).toStrictEqual(withoutTime(single));
    } finally {
      vi.useRealTimers();
    }
  }, 30000);

  it("returns null once more trials fail than the caller's cap, and the whole result at the cap", async () => {
    const { runMonteCarloOffThread } = await clientWith(2);
    const failures = Math.round((1 - single.successRate) * input.numTrials);
    expect(failures).toBeGreaterThan(0);
    const coast = { priority: "coastFire" } as const;
    const over = { ...coast, maxFailures: failures - 1 };
    expect(await runMonteCarloOffThread(input, over)).toBeNull();
    const atCap = { ...coast, maxFailures: failures };
    const whole = await runMonteCarloOffThread(input, atCap);
    expect(whole && withoutTime(whole)).toStrictEqual(withoutTime(single));
  }, 30000);

  it("hands out no block after a capped run stops", async () => {
    const { runMonteCarloOffThread } = await clientWith(1);
    // A cap no run can meet: the first block back stops the run, before its second starts.
    const stopped = { priority: "coastFire", maxFailures: -1 } as const;
    expect(await runMonteCarloOffThread(input, stopped)).toBeNull();
    expect(pool.posted.map((block) => block.range)).toStrictEqual([
      { from: 0, to: 100 },
    ]);
  }, 30000);

  it("rejects a run that can't start with its reason", async () => {
    const { runMonteCarloOffThread } = await clientWith(4);
    await expect(
      runMonteCarloOffThread({ ...input, assetClasses: [] }, page),
    ).rejects.toThrow(SIMULATION_NOT_CONFIGURED_MESSAGE.no_asset_classes);
  }, 30000);
});
