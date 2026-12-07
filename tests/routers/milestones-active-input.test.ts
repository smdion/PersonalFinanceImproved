/**
 * milestones.recordReached's input (activeMilestoneInput): holdings and
 * buying months are read only for a viewer with the portfolio permission,
 * brokerage goals only with the brokerage permission (admins hold all), as
 * the Milestones page gates them (use-milestones.ts); a failed optional
 * read becomes null with a warning (RULES § Permission & Security Gates).
 */
import "./setup-mocks";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  adminSession,
  createTestCallerFor,
  createViewerSessionWithPermissions,
  seedJob,
  seedPerson,
  viewerSession,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import { SK_EFUND_BUDGET_COLUMN } from "@/lib/constants/settings-keys";
import { MILESTONE_INPUT_PERMISSION } from "@/lib/config/milestone-input-permissions";
import { milestonesRouter } from "@/server/routers/milestones";

const createTestCaller = createTestCallerFor({
  milestones: milestonesRouter,
});

const reads = vi.hoisted(() => ({
  savings: vi.fn(),
  holdings: vi.fn(),
  buyingMonths: vi.fn(),
  goals: vi.fn(),
  log: vi.fn(),
}));

vi.mock("@/server/services/investments/holdings-overview", async (orig) => ({
  ...(await orig<
    typeof import("@/server/services/investments/holdings-overview")
  >()),
  loadHoldingsOverview: reads.holdings,
}));
vi.mock("@/server/services/investments/buying-months", () => ({
  loadBuyingMonths: reads.buyingMonths,
}));
vi.mock("@/server/services/savings/summary", async (orig) => {
  const real = await orig<typeof import("@/server/services/savings/summary")>();
  return {
    ...real,
    computeSavingsSummary: (
      ...args: Parameters<typeof real.computeSavingsSummary>
    ) => {
      reads.savings(args[1]);
      return real.computeSavingsSummary(...args);
    },
  };
});
vi.mock("@/server/data/brokerage-goals", () => ({
  listBrokerageGoals: reads.goals,
}));
vi.mock("@/lib/logger", async (orig) => ({
  ...(await orig<typeof import("@/lib/logger")>()),
  log: reads.log,
}));

beforeEach(() => {
  for (const f of Object.values(reads)) f.mockReset();
  reads.holdings.mockResolvedValue(null);
  reads.buyingMonths.mockResolvedValue([]);
  reads.goals.mockResolvedValue([]);
});

async function record(session: Parameters<typeof createTestCaller>[0]) {
  const { caller, db, cleanup } = await createTestCaller(session);
  try {
    const personId = await seedPerson(db, "Test Person", "1990-01-01");
    seedJob(db, personId);
    await caller.milestones.recordReached();
  } finally {
    cleanup();
  }
}

describe("milestones.recordReached — what the input reads, by viewer", () => {
  it("a viewer with neither permission: no holdings, buying months or goals", async () => {
    await record(viewerSession);
    expect(reads.holdings).not.toHaveBeenCalled();
    expect(reads.buyingMonths).not.toHaveBeenCalled();
    expect(reads.goals).not.toHaveBeenCalled();
  });

  it("each permission reads only its own rows; an admin reads all three", async () => {
    const cases = [
      [createViewerSessionWithPermissions(["portfolio"]), 1, 0],
      [createViewerSessionWithPermissions(["brokerage"]), 0, 1],
      [adminSession, 1, 1],
    ] as const;
    for (const [session, portfolioReads, goalReads] of cases) {
      for (const f of [reads.holdings, reads.buyingMonths, reads.goals])
        f.mockClear();
      await record(session);
      expect(reads.holdings).toHaveBeenCalledTimes(portfolioReads);
      expect(reads.buyingMonths).toHaveBeenCalledTimes(portfolioReads);
      expect(reads.goals).toHaveBeenCalledTimes(goalReads);
    }
  });

  it("each optional read follows MILESTONE_INPUT_PERMISSION", async () => {
    const readOf = [
      ["holdings", reads.holdings],
      ["buyingMonths", reads.buyingMonths],
      ["brokerageGoals", reads.goals],
    ] as const;
    for (const [input] of readOf) {
      const permission = MILESTONE_INPUT_PERMISSION[input];
      for (const [, read] of readOf) read.mockClear();
      await record(createViewerSessionWithPermissions([permission]));
      for (const [other, read] of readOf)
        expect(read, `${input} → ${other}`).toHaveBeenCalledTimes(
          MILESTONE_INPUT_PERMISSION[other] === permission ? 1 : 0,
        );
    }
  });

  it("goals far out record goalHorizon only for a viewer who may see them", async () => {
    // Every goal past the conservative horizon judges goalHorizon reached
    // (investing.ts goalHorizon); the Milestones page shows goals only with
    // the brokerage permission (use-milestones.ts), so recording must too.
    reads.goals.mockResolvedValue([{ name: "Far goal", targetYear: 2200 }]);
    const recorded = async (
      session: Parameters<typeof createTestCaller>[0],
    ) => {
      const { caller, db, cleanup } = await createTestCaller(session);
      try {
        const personId = await seedPerson(db, "Test Person", "1990-01-01");
        seedJob(db, personId);
        await caller.milestones.recordReached();
        return (await caller.milestones.getFirstReached())?.reached ?? {};
      } finally {
        cleanup();
      }
    };
    expect(await recorded(viewerSession)).not.toHaveProperty("goalHorizon");
    expect(
      await recorded(createViewerSessionWithPermissions(["brokerage"])),
    ).toHaveProperty("goalHorizon");
  });

  it("a failed optional read is null with a warning, not a failed record", async () => {
    reads.holdings.mockRejectedValue(new Error("fund facts down"));
    await expect(record(adminSession)).resolves.toBeUndefined();
    expect(reads.log).toHaveBeenCalledWith(
      "warn",
      "milestones.active_input_read_failed",
      { read: "holdings", error: "fund facts down" },
    );
  });

  it('the savings summary resolves the e-fund\'s column itself (a stored "1" included)', async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const personId = await seedPerson(db, "Test Person", "1990-01-01");
      seedJob(db, personId);
      db.insert(schema.appSettings)
        .values({ key: SK_EFUND_BUDGET_COLUMN, value: "1" })
        .run();
      await caller.milestones.recordReached();
      // No override from a typed read of the setting: resolveEfundTierIndex
      // reads it, digit string included (efund-expenses.test.ts).
      expect(reads.savings).toHaveBeenCalledWith(undefined);
    } finally {
      cleanup();
    }
  });
});
