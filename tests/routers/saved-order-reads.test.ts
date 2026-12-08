/**
 * Reads whose rows are listed by first appearance or added as floats take
 * saved (id) order on either database. Each case saves rows, then updates
 * the first one twice on an indexed column, so PostgreSQL's new version of
 * it sits after the others; on SQLite a read with no ORDER BY comes back
 * reversed (as in snapshot-row-order.test.ts). Invented rows only.
 */
import "./setup-mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema-sqlite";
import {
  adminSession,
  createTestCallerFor,
  seedPerformanceAccount,
} from "./setup";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";
import { assetsRouter } from "@/server/routers/assets";
import { investmentsRouter } from "@/server/routers/investments";
import { netWorthRouter } from "@/server/routers/net-worth";

const createTestCaller = createTestCallerFor({
  assets: assetsRouter,
  investments: investmentsRouter,
  netWorth: netWorthRouter,
});

vi.mock("@/server/services/investments/market-prices", () => ({
  readLatestMarketCloses: vi.fn(async () => new Map()),
  getBenchmarkMonthlyPrices: vi.fn(async () => null),
}));

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;
let t: Ctx;

beforeEach(async () => {
  t = await createTestCaller(adminSession);
});
afterEach(() => t.cleanup());

const unorderedReadsReversed = () => {
  if (!ROUTERS_ON_POSTGRES)
    t.sqlite.exec("PRAGMA reverse_unordered_selects = ON");
};

/** Boat saved first, then Art, both in 2025; Boat is then updated twice. */
function seedOtherAssets() {
  const ids = ["Invented Boat", "Invented Art"].map(
    (name) =>
      t.db
        .insert(schema.otherAssetItems)
        .values({ name, year: 2025, value: "100" })
        .returning({ id: schema.otherAssetItems.id })
        .get().id,
  );
  for (const year of [2024, 2025])
    t.db
      .update(schema.otherAssetItems)
      .set({ year })
      .where(eq(schema.otherAssetItems.id, ids[0]!))
      .run();
  unorderedReadsReversed();
}

const SAVED_ORDER = ["Invented Boat", "Invented Art"];

describe("reads in saved order on either database", () => {
  it("Net Worth lists the other-asset items in saved order", async () => {
    seedOtherAssets();
    const { otherAssetItems } = await t.caller.netWorth.computeSummary();
    expect(otherAssetItems.map((i) => i.name)).toEqual(SAVED_ORDER);
  });

  it("the asset summary lists a year's other-asset items in saved order", async () => {
    seedOtherAssets();
    const { current } = await t.caller.assets.computeSummary({});
    expect(current.otherAssetItems.map((i) => i.name)).toEqual(SAVED_ORDER);
  });

  it("the investment comparison adds a year's rows in saved order", async () => {
    const amounts = ["0.1", "0.2", "0.3"];
    const ids = amounts.map((endingBalance, index) => {
      const accountLabel = `Invented ${index}`;
      const performanceAccountId = seedPerformanceAccount(t.db, {
        accountLabel,
      });
      return t.db
        .insert(schema.accountPerformance)
        .values({
          year: 2024,
          performanceAccountId,
          institution: "Fidelity",
          accountLabel,
          beginningBalance: "0",
          totalContributions: "0",
          yearlyGainLoss: "0",
          endingBalance,
          employerContributions: "0",
          fees: "0",
          distributions: "0",
          isActive: true,
          parentCategory: "Retirement",
        })
        .returning({ id: schema.accountPerformance.id })
        .get().id;
    });
    for (const year of [2023, 2024])
      t.db
        .update(schema.accountPerformance)
        .set({ year })
        .where(eq(schema.accountPerformance.id, ids[0]!))
        .run();
    unorderedReadsReversed();
    const { years } = await t.caller.investments.computeComparison({
      fromYear: 2024,
    });
    expect(years[0]?.end).toBe(0.1 + 0.2 + 0.3);
  });
});
