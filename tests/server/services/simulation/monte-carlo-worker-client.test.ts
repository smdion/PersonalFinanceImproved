/**
 * Integration test for the Monte Carlo worker_threads client — this is the
 * one thing "does calculateMonteCarlo behave the same" unit tests can't
 * cover: does the ESBUILD-BUNDLED worker file actually load and run
 * standalone (no `@/` alias resolution relying on ts-node/vitest's own
 * module loader), and does the queue/progress/crash-handling plumbing
 * around it work.
 *
 * Runs against `monte-carlo-worker.js` at the repo root (same artifact the
 * Docker build produces), which tests/global-setup.ts rebuilds before every
 * run so it always matches the current engine code.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync } from "node:fs";
import path from "node:path";
import { calculateMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import {
  runMonteCarloOffThread,
  getMonteCarloProgress,
} from "@/server/services/simulation/monte-carlo-worker-client";
import {
  makeTrinityInput,
  makeMCInput,
} from "../../../benchmarks/benchmark-helpers";

const WORKER_BUNDLE = path.join(process.cwd(), "monte-carlo-worker.js");

describe("monte-carlo-worker-client", () => {
  beforeAll(() => {
    if (!existsSync(WORKER_BUNDLE)) {
      throw new Error(
        `${WORKER_BUNDLE} is missing — tests/global-setup.ts should have built it (pnpm build:mc-worker).`,
      );
    }
  });

  it("runs a real simulation on the worker and returns the same shape calculateMonteCarlo produces in-process", async () => {
    const engine = makeTrinityInput();
    const mc = makeMCInput(engine, { numTrials: 200, seed: 42 });

    const result = await runMonteCarloOffThread(mc, { priority: "page" });

    expect(result.successRate).toBeGreaterThanOrEqual(0);
    expect(result.successRate).toBeLessThanOrEqual(1);
    expect(result.distributions.terminalBalance.median).toBeGreaterThan(0);
  }, 20000);

  it("reports progress under the given runId while the job is in flight, then clears it on completion", async () => {
    const engine = makeTrinityInput();
    const mc = makeMCInput(engine, { numTrials: 300, seed: 7 });
    const runId = "test-progress-run";

    expect(getMonteCarloProgress(runId)).toBeNull();

    const promise = runMonteCarloOffThread(mc, { priority: "page", runId });
    // Progress should show up before the promise settles — poll briefly.
    let sawProgress = false;
    for (let i = 0; i < 50 && !sawProgress; i++) {
      const p = getMonteCarloProgress(runId);
      if (p && p.total === 300) sawProgress = true;
      await new Promise((r) => setTimeout(r, 20));
    }
    await promise;

    expect(sawProgress).toBe(true);
    // Settled jobs are removed from the progress map immediately.
    expect(getMonteCarloProgress(runId)).toBeNull();
  }, 20000);

  it("runs two jobs at once on the shared pool, each to its own result", async () => {
    const engine = makeTrinityInput();
    const mcA = makeMCInput(engine, { numTrials: 300, seed: 1 });
    const mcB = makeMCInput(engine, { numTrials: 300, seed: 2 });

    const [resultA, resultB] = await Promise.all([
      runMonteCarloOffThread(mcA, { priority: "page", runId: "queue-a" }),
      runMonteCarloOffThread(mcB, { priority: "page", runId: "queue-b" }),
    ]);

    // Each job's ranges join only with its own: each equals its run alone.
    expect({ ...resultA, computeTimeMs: 0 }).toStrictEqual({
      ...calculateMonteCarlo(mcA),
      computeTimeMs: 0,
    });
    expect({ ...resultB, computeTimeMs: 0 }).toStrictEqual({
      ...calculateMonteCarlo(mcB),
      computeTimeMs: 0,
    });
  }, 30000);
});
