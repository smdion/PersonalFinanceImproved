/**
 * A Retirement budget amount or column saved on a Retirement Profile that
 * can't be read (a restored or hand-edited row) is left out of the run, so it
 * reads today's Budget for that part, and the run names it.
 */
import "./setup-mocks";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createTestCallerFor,
  seedFirstProfileWithRaise,
  seedStandardDataset,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import { buildEnginePayload } from "@/server/services/projection/engine-payload/build-engine-payload";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import { ROUTERS_ON_POSTGRES } from "./postgres-router-db";
import { budgetRouter } from "@/server/routers/budget";
import { projectionRouter } from "@/server/routers/projection";

const createTestCaller = createTestCallerFor({
  budget: budgetRouter,
  projection: projectionRouter,
});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;
type Saved = {
  retirementBudgetAmount?: string;
  retirementBudgetColumn?: number;
};

describe("a Retirement budget saved in a form the run can't read", () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await createTestCaller();
    const ids = seedStandardDataset(ctx.db);
    ctx.db
      .insert(schema.retirementSettings)
      .values({
        personId: ids.personId,
        retirementAge: 65,
        endAge: 90,
        returnAfterRetirement: "0.05",
        annualInflation: "0.03",
        withdrawalRate: "0.04",
        socialSecurityMonthly: "2500",
        ssStartAge: 67,
        filingStatus: "MFJ",
      })
      .run();
    seedFirstProfileWithRaise(ctx.db, "0.02");
    ctx.db
      .insert(schema.returnRateTable)
      .values({ age: 35, rateOfReturn: "0.07" })
      .run();
  });
  afterAll(() => ctx.cleanup());

  /** The run's Retirement budget and notes with `saved` on every profile. */
  async function runWith(saved: Saved) {
    ctx.db
      .update(schema.retirementProfiles)
      .set({
        retirementBudgetAmount: null,
        retirementBudgetColumn: null,
        ...saved,
      })
      .run();
    const payload = await buildEnginePayload(
      ctx.rawDb,
      await fetchRetirementData(ctx.rawDb),
      { asOf: new Date() },
    );
    const response = await ctx.caller.projection.computeProjection({});
    return {
      expenses: payload!.decumulationExpenses,
      warnings: response.result!.warnings ?? [],
    };
  }

  // Only SQLite's text column can hold "abc"; PostgreSQL's numeric refuses it.
  it.each(ROUTERS_ON_POSTGRES ? [["-5"]] : [["abc"], ["-5"]])(
    "a saved amount %j spends the budget's lines, with a note",
    async (amount) => {
      const unset = await runWith({});
      const read = await runWith({ retirementBudgetAmount: amount });
      expect(read.expenses).toBe(unset.expenses);
      expect(read.warnings).toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            /^The Retirement budget amount saved in Retirement Profile ".+" can't be read/,
          ),
        ]),
      );
    },
  );

  it("a saved column below 0 reads the active column, with a note", async () => {
    const unset = await runWith({});
    const read = await runWith({ retirementBudgetColumn: -1 });
    expect(read.expenses).toBe(unset.expenses);
    expect(read.warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^The Retirement budget column saved in Retirement Profile ".+" can't be read/,
        ),
      ]),
    );
  });

  it("a readable amount is spent, with no note", async () => {
    const read = await runWith({ retirementBudgetAmount: "48000" });
    expect(read.expenses).toBe(48_000);
    expect(read.warnings.join("\n")).not.toMatch(/Retirement budget/);
  });

  it.each([
    ["-5", false],
    ["48000", true],
  ])(
    "the payoff note reads a saved amount %j as typed: %j",
    async (amount, typed) => {
      await runWith({ retirementBudgetAmount: amount });
      const choices = await ctx.caller.budget.listMortgageItemChoices({
        loanId: 1,
      });
      expect(choices.retirementTyped).toBe(typed);
    },
  );
});
