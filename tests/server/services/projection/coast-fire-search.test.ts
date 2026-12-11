/**
 * Coast FIRE's Simulation search (services/projection/coast-fire.ts) on a scripted pool: a probe
 * passes from one age on, so the search's path is known. Each age runs once, and the found age's
 * figures are that age's own probe.
 */
import "../../../routers/setup-mocks";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import type { MonteCarloInput } from "@/lib/pure/simulation/monte-carlo.types";

/** The scripted probes pass from this age on (the household's plan retires later). */
const PASS_AGE = 48;

const pool = vi.hoisted(() => ({
  calls: [] as { age: number; maxFailures?: number; result: unknown }[],
}));

vi.mock("@/server/services/simulation/monte-carlo-worker-client", async () => {
  const { calculateMonteCarlo } =
    await import("@/lib/pure/simulation/monte-carlo");
  return {
    runMonteCarloOffThread: async (
      input: MonteCarloInput,
      options: { maxFailures?: number },
    ) => {
      const { engineInput } = input;
      const coastYear = engineInput.profileSwitches?.at(-1)?.year ?? 0;
      const age =
        engineInput.currentAge + coastYear - engineInput.asOfDate.getFullYear();
      const passes = age >= PASS_AGE;
      // A capped probe that fails stops early with null, as the pool's does.
      const result =
        options.maxFailures !== undefined && !passes
          ? null
          : {
              ...calculateMonteCarlo({ ...input, numTrials: 5 }),
              successRate: passes ? 0.95 : 0.5,
            };
      pool.calls.push({ age, maxFailures: options.maxFailures, result });
      return result;
    },
    getMonteCarloProgress: () => null,
    callerLeft: (cause: unknown) => new Error(String(cause)),
  };
});
// The verdict reads the scripted rate alone: the first-year need has its own cases.
vi.mock("@/lib/pure/retirement/coast-fire", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/pure/retirement/coast-fire")
  >()),
  simulatedCoastFirePasses: (run: { successRate: number }, threshold: number) =>
    run.successRate >= threshold,
}));

describe("Coast FIRE's Simulation search", () => {
  beforeAll(async () => {
    const { BASELINE_NOW } = await import("../../../baseline/router-suite");
    vi.useFakeTimers({ toFake: ["Date"], now: BASELINE_NOW });
    // The router harness's first import transforms most of the app; it runs once here.
    await import("../../../routers/setup");
  }, 120_000);
  afterAll(() => {
    vi.useRealTimers();
  });

  /** The search's result on a baseline household whose plan retires after PASS_AGE. */
  async function search() {
    const { createTestCaller } = await import("../../../routers/setup-app");
    const { HOUSEHOLDS } = await import("../../../baseline/households");
    const { seedHousehold } = await import("../../../baseline/seed");
    const { PROCEDURES, callProcedure } =
      await import("../../../baseline/procedures");
    const household = HOUSEHOLDS.find((h) => h.key === "e2e-b")!;
    const { caller, cleanup } = await createTestCaller();
    try {
      const ids = await seedHousehold(caller, household);
      const procedure = PROCEDURES.find(
        (p) => p.path === "projection.computeCoastFireSimulation",
      )!;
      pool.calls = [];
      const response = (await callProcedure(
        caller,
        procedure,
        procedure.input?.({ household, ids }),
      )) as {
        result: { coastFireAge: number; probesRun: number; mcResult: unknown };
      };
      return response.result;
    } finally {
      await cleanup();
    }
  }

  it("runs each age once, and shows the found age's own probe", async () => {
    const result = await search();
    expect(result.coastFireAge).toBe(PASS_AGE);
    const ages = pool.calls.map((call) => call.age);
    expect(new Set(ages).size).toBe(ages.length);
    expect(result.probesRun).toBe(ages.length);
    const found = pool.calls.find((call) => call.age === PASS_AGE);
    expect(result.mcResult).toStrictEqual(found?.result);
    expect(result).not.toHaveProperty("warning");
  }, 120_000);

  it("caps only the search's middle probes, at the failures a pass allows", async () => {
    const { simulatedCoastFireMaxFailures } =
      await import("@/lib/pure/retirement/coast-fire");
    const { DEFAULT_SIMULATION, SIMULATION_CONFIDENCE_THRESHOLD } =
      await import("@/lib/constants");
    const result = await search();
    expect(result.coastFireAge).toBe(PASS_AGE);
    // Stopping today and the year before retiring run whole: their figures are shown.
    const [stopNow, stopLate, ...middle] = pool.calls;
    expect([stopNow?.maxFailures, stopLate?.maxFailures]).toStrictEqual([
      undefined,
      undefined,
    ]);
    expect(middle.length).toBeGreaterThan(1);
    const cap = simulatedCoastFireMaxFailures(
      DEFAULT_SIMULATION.coastFireTrials,
      SIMULATION_CONFIDENCE_THRESHOLD,
    );
    expect(middle.every((call) => call.maxFailures === cap)).toBe(true);
  }, 120_000);
});
