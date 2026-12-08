/**
 * The projection load memo (`prepareProjectionRun` through `scope.share`):
 * for every reviewed household, a page's projection queries fired as one
 * batch load its data once, and each gets what it gets alone. Another
 * selection, day or a mutation loads again; a call without a memo loads its own.
 */
import "../routers/setup-mocks";
import "../baseline/mocks";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createCallerFactory } from "@/server/trpc";
import {
  createReadMemo,
  invalidateRequestReads,
} from "@/server/data/request-scope";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import { appRouter } from "@/server/routers";
import { adminSession } from "../routers/setup";
import { createTestCaller } from "../routers/setup-app";
import { seedHousehold, type Caller, type SeededIds } from "../baseline/seed";
import { REVIEWED_HOUSEHOLDS } from "../baseline/households-reviewed";
import { BASELINE_NOW } from "../baseline/router-suite";
import { callProcedure } from "../baseline/procedures";

vi.mock(
  "@/server/services/projection/engine-payload/load",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/server/services/projection/engine-payload/load")
      >();
    return {
      ...actual,
      fetchRetirementData: vi.fn(actual.fetchRetirementData),
    };
  },
);

const loads = () => vi.mocked(fetchRetirementData).mock.calls.length;

/** A page's projection queries and the input each sends. */
type Call = [path: string, input: Record<string, unknown>];

function pages(ids: SeededIds): Record<string, Call[]> {
  const selection = {
    contribution: ids.contributionProfile,
    salary: ids.salaryProfile,
  };
  const simulation = { selection, numTrials: 100, seed: 31 };
  return {
    // The Retirement card: projection, Coast FIRE and its two peeks.
    dashboard: [
      ["projection.computeProjection", { selection }],
      ["projection.computeCoastFire", { selection }],
      ["projection.getSimulationSummary", simulation],
      ["projection.computeCoastFireSimulation", { selection, peekOnly: true }],
    ],
    retirement: [
      ["projection.getProjectionMetadata", { selection }],
      ["projection.computeCoastFire", { selection }],
      ["projection.computeWithdrawalBracketOptimizer", { selection }],
      ["projection.computeProjection", { selection }],
      ["projection.computeSimulation", simulation],
      ["projection.getSimulationSummary", simulation],
    ],
  };
}

/** A call's result as plain JSON values: compared by value, not key order
 *  (PostgreSQL's jsonb returns a cached result's keys sorted). */
async function call(caller: Caller, [path, input]: Call): Promise<unknown> {
  const p = { path, input: () => input };
  return JSON.parse(JSON.stringify(await callProcedure(caller, p, input)));
}

/** A household seeded once for its describe, and a caller whose calls
 *  share one frozen memo, as one HTTP batch's do. */
function seeded(key: string) {
  const household = REVIEWED_HOUSEHOLDS.find((h) => h.key === key)!;
  const state: {
    harness?: Awaited<ReturnType<typeof createTestCaller>>;
    ids?: SeededIds;
  } = {};
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: BASELINE_NOW });
    state.harness = await createTestCaller();
    state.ids = await seedHousehold(state.harness.caller, household);
  }, 120_000);
  afterAll(() => {
    state.harness?.cleanup();
    vi.useRealTimers();
  });
  beforeEach(() => {
    vi.mocked(fetchRetirementData).mockClear();
  });
  const batchCaller = (): Caller =>
    createCallerFactory(appRouter)({
      db: state.harness!.rawDb,
      session: adminSession,
      demoSchema: null,
      reads: createReadMemo({ freeze: true }),
    });
  return { state, batchCaller };
}

describe.each(REVIEWED_HOUSEHOLDS.map((h) => h.key))(
  "one projection load per request batch: %s",
  (key) => {
    const { state, batchCaller } = seeded(key);

    it.each(["dashboard", "retirement"])(
      "%s: one load for the batch, each result as alone",
      async (page) => {
        const calls = pages(state.ids!)[page]!;
        const alone: unknown[] = [];
        for (const c of calls) alone.push(await call(state.harness!.caller, c));
        expect(loads()).toBe(calls.length);

        vi.mocked(fetchRetirementData).mockClear();
        const batch = batchCaller();
        const together = await Promise.all(calls.map((c) => call(batch, c)));
        expect(together).toEqual(alone);
        expect(loads()).toBe(1);
      },
      120_000,
    );
  },
);

describe("what loads again", () => {
  const { state, batchCaller } = seeded("ws-h3");

  it("another selection, another day and a mutation", async () => {
    const ids = state.ids!;
    const batch = batchCaller();
    const selection = { contribution: ids.contributionProfile };
    await call(batch, ["projection.getProjectionMetadata", { selection }]);
    await call(batch, ["projection.getProjectionMetadata", {}]);
    await call(batch, ["projection.getProjectionMetadata", { selection }]);
    expect(loads()).toBe(2);

    vi.setSystemTime(BASELINE_NOW.getTime() + 24 * 60 * 60 * 1000);
    await call(batch, ["projection.getProjectionMetadata", { selection }]);
    vi.setSystemTime(BASELINE_NOW);
    expect(loads()).toBe(3);

    invalidateRequestReads();
    await call(batch, ["projection.getProjectionMetadata", { selection }]);
    expect(loads()).toBe(4);
  });
});
