/**
 * The Relocation tool's saved comparisons list reads each row's params
 * leniently: a row the Relocation queries can't take (a restored or
 * hand-edited one) lists with params null, so the tool names it rather than
 * sending it to a query that refuses it. The row stays as stored.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestCallerFor } from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import type { RelocationScenarioParams } from "@/lib/db/schema";
import { projectionRouter } from "@/server/routers/projection";

const createTestCaller = createTestCallerFor({
  projection: projectionRouter,
});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;

const params: RelocationScenarioParams = {
  moveYear: null,
  currentProfileId: 1,
  currentBudgetColumn: 0,
  currentExpenseOverride: null,
  relocationProfileId: 2,
  relocationBudgetColumn: 0,
  relocationExpenseOverride: null,
  yearAdjustments: [],
  largePurchases: [],
  currentContributionProfileId: null,
  relocationContributionProfileId: null,
};

describe("relocationScenarios.list", () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await createTestCaller();
  });
  afterAll(() => ctx.cleanup());

  /** The listed params of a row saved with `stored`. */
  async function listed(name: string, stored: unknown) {
    ctx.db
      .insert(schema.relocationScenarios)
      .values({
        name,
        params: stored as RelocationScenarioParams,
      })
      .run();
    const rows = await ctx.caller.projection.relocationScenarios.list();
    return rows.find((r) => r.name === name)?.params;
  }

  it("lists a readable row's params as stored", async () => {
    expect(await listed("readable", params)).toEqual(params);
  });

  it.each([
    ["an id that isn't an integer", { ...params, currentProfileId: "1" }],
    ["a column below 0", { ...params, relocationBudgetColumn: -1 }],
    ["a missing field", { ...params, currentProfileId: undefined }],
  ])("lists a row with %s as params null", async (what, stored) => {
    expect(await listed(what, stored)).toBeNull();
  });

  it("lists a stored large purchase a save refuses as stored, for the queries to read and name", async () => {
    const stored = {
      ...params,
      largePurchases: [
        {
          name: "House",
          purchasePrice: -5000,
          downPaymentPercent: 1.5,
          loanRate: 6.5,
          loanTermYears: 7.5,
          ongoingMonthlyCost: -1,
          saleProceeds: -1,
          purchaseYear: 2030,
        },
      ],
    };
    expect(await listed("lenient purchase", stored)).toEqual(stored);
  });

  it("fills a field an older row left out with its default", async () => {
    const { moveYear: _moveYear, ...older } = params;
    expect(await listed("older", older)).toEqual(params);
  });
});
