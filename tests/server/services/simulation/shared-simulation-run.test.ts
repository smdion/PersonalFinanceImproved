/**
 * The page's Simulation run (shared-simulation-run.ts): identical requests share one pool run,
 * a caller that leaves stops waiting alone, the last one to leave cancels the run, and a forced
 * run never joins another.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Db } from "@/lib/db";
import type {
  MonteCarloInput,
  MonteCarloResult,
} from "@/lib/pure/simulation/monte-carlo.types";
import { runPageSimulation } from "@/server/services/simulation/shared-simulation-run";

/** Each pool run asked for, with a way to finish it. */
const pool = vi.hoisted(() => ({
  runs: [] as {
    seed: number;
    signal: AbortSignal | undefined;
    finish: (result: unknown) => void;
  }[],
  cached: [] as { db: Db; inputHash: string; seed: number | null }[],
}));

vi.mock(
  "@/server/services/simulation/monte-carlo-worker-client",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    runMonteCarloOffThread: (
      input: MonteCarloInput,
      options: { signal?: AbortSignal },
    ) =>
      new Promise((resolve) =>
        pool.runs.push({
          seed: input.seed,
          signal: options.signal,
          finish: resolve,
        }),
      ),
  }),
);
vi.mock("@/server/services/projection/projection-cache", () => ({
  generateSeed: () => 7,
  writeProjectionCache: async (
    db: Db,
    inputHash: string,
    _result: unknown,
    seed: number | null,
  ) => {
    pool.cached.push({ db, inputHash, seed });
  },
}));

// Stand-ins: the mocked pool and cache never read them.
const db = {} as Db;
const input = { numTrials: 500, seed: undefined } as Parameters<
  typeof runPageSimulation
>[2];
const result = { successRate: 0.9 } as MonteCarloResult;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  pool.runs = [];
  pool.cached = [];
});

describe("runPageSimulation", () => {
  it("runs once for identical requests in flight, and each caller caches it through its own db", async () => {
    const otherDb = {} as Db;
    const first = runPageSimulation({ db }, "hash-a", input, {});
    const second = runPageSimulation({ db: otherDb }, "hash-a", input, {});
    await settle();
    expect(pool.runs).toHaveLength(1);
    pool.runs[0]!.finish(result);
    const [a, b] = await Promise.all([first, second]);
    expect(a).toStrictEqual(b);
    expect(a).toMatchObject({ result, usedSeed: 7 });
    expect(pool.cached[0]!.db).toBe(db);
    expect(pool.cached[1]!.db).toBe(otherDb);
    expect(pool.cached.map(({ inputHash, seed }) => [inputHash, seed])).toEqual(
      [
        ["hash-a", 7],
        ["hash-a", 7],
      ],
    );
  });

  it("starts a new run once the shared one is done", async () => {
    const first = runPageSimulation({ db }, "hash-a", input, {});
    await settle();
    pool.runs[0]!.finish(result);
    await first;
    void runPageSimulation({ db }, "hash-a", input, {});
    await settle();
    expect(pool.runs).toHaveLength(2);
  });

  it("lets one caller leave while another still waits, and cancels the run when the last leaves", async () => {
    const leaving = new AbortController();
    const staying = new AbortController();
    const left = runPageSimulation(
      { db, signal: leaving.signal },
      "hash-b",
      input,
      {},
    );
    const kept = runPageSimulation(
      { db, signal: staying.signal },
      "hash-b",
      input,
      {},
    );
    await settle();
    leaving.abort();
    await expect(left).rejects.toMatchObject({ code: "CLIENT_CLOSED_REQUEST" });
    expect(pool.runs[0]!.signal!.aborted).toBe(false);

    staying.abort();
    await expect(kept).rejects.toMatchObject({ code: "CLIENT_CLOSED_REQUEST" });
    expect(pool.runs[0]!.signal!.aborted).toBe(true);
    // A new request after the cancel starts its own run.
    void runPageSimulation({ db }, "hash-b", input, {});
    await settle();
    expect(pool.runs).toHaveLength(2);
  });

  it("never joins a forced run, which keeps its caller's signal", async () => {
    const controller = new AbortController();
    void runPageSimulation({ db }, "hash-c", input, {});
    void runPageSimulation(
      { db, signal: controller.signal },
      "hash-c",
      { ...input, seed: 11 },
      { forceRefresh: true },
    );
    await settle();
    expect(pool.runs.map((run) => run.seed)).toStrictEqual([7, 11]);
    expect(pool.runs[1]!.signal).toBe(controller.signal);
  });
});
