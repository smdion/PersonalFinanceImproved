/**
 * The engine CPU measure (scripts/perf/engine-cpu.ts runs it): each household's Simulation input,
 * as the server builds it, run on one thread with a fixed seed, timed in CPU ms.
 *
 * With ENGINE_CPU_OUT set it runs ENGINE_CPU_TRIALS trials ENGINE_CPU_REPS times per household and
 * appends one JSON line (each household's fastest rep) to that file. Without it, a few trials only
 * check that every household still builds an input and runs.
 */
import "../routers/setup-mocks";
import * as fs from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const captured = vi.hoisted(() => {
  const state: { input: object | null } = { input: null };
  return state;
});

vi.mock("@/server/services/simulation/monte-carlo-worker-client", async () => {
  const { calculateMonteCarlo } =
    await import("@/lib/pure/simulation/monte-carlo");
  return {
    runMonteCarloOffThread: async (input: Record<string, unknown>) => {
      captured.input = input;
      return calculateMonteCarlo({ ...input, numTrials: 2 } as never);
    },
    getMonteCarloProgress: () => null,
  };
});
vi.mock("@/server/services/projection/projection-cache", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  readProjectionCache: async () => null,
  writeProjectionCache: async () => undefined,
}));

import { calculateMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import { PROCEDURES, callProcedure } from "../baseline/procedures";
import { HOUSEHOLDS } from "../baseline/households";
import { BASELINE_NOW } from "../baseline/router-suite";
import { seedHousehold } from "../baseline/seed";
import { createTestCaller } from "../routers/setup-app";

/** Two of the slowest baseline households and the heaviest reviewed one. */
const ENGINE_CPU_HOUSEHOLDS = ["e2e-d", "e2e-b", "ws-h1"];
const SEED = 4242;
const OUT = process.env.ENGINE_CPU_OUT;
const TRIALS = Number(process.env.ENGINE_CPU_TRIALS ?? (OUT ? 200 : 3));
const REPS = Number(process.env.ENGINE_CPU_REPS ?? 1);
const measured: Record<string, { cpuMs: number; trials: number }> = {};

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: BASELINE_NOW });
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new Error("network disabled"))),
  );
});
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  if (OUT)
    fs.appendFileSync(
      OUT,
      `${JSON.stringify({ label: process.env.ENGINE_CPU_LABEL ?? "", measured })}\n`,
    );
});

/** The Simulation input the server builds for one seeded household. */
async function simulationInput(key: string): Promise<object> {
  const household = HOUSEHOLDS.find((h) => h.key === key);
  if (!household) throw new Error(`engine-cpu: no household ${key}`);
  const { caller, cleanup } = await createTestCaller();
  try {
    const ids = await seedHousehold(caller, household);
    const procedure = PROCEDURES.find(
      (p) => p.path === "projection.computeSimulation",
    )!;
    captured.input = null;
    await callProcedure(
      caller,
      procedure,
      procedure.input?.({ household, ids }),
    );
    if (!captured.input)
      throw new Error(`engine-cpu: ${key} ran no Simulation`);
    return captured.input;
  } finally {
    await cleanup();
  }
}

/** One seeded run's CPU time on this thread, in ms. */
function cpuMs(input: object): number {
  const start = process.cpuUsage();
  calculateMonteCarlo({ ...input, numTrials: TRIALS, seed: SEED } as never);
  const used = process.cpuUsage(start);
  return (used.user + used.system) / 1000;
}

it.each(ENGINE_CPU_HOUSEHOLDS)(
  "%s: a seeded Simulation runs and is timed",
  async (key) => {
    const input = await simulationInput(key);
    const reps = Array.from({ length: REPS }, () => cpuMs(input));
    const fastest = Math.min(...reps);
    expect(fastest).toBeGreaterThan(0);
    measured[key] = { cpuMs: Math.round(fastest), trials: TRIALS };
  },
  3_600_000,
);
