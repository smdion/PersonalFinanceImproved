/**
 * A stored account type this version doesn't know (saved by a newer Ledgr,
 * say): the projection and Tax Buckets leave that money out and say so,
 * naming the row and its amount. A saved setting naming one (the withdrawal
 * order or splits, a "Changes by year" row) drops it and says so; the
 * editors read it the same way, and their saves keep it (owner
 * Q-unknown-category-erase (b)).
 */
import "./setup-mocks";
import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  adminSession,
  createTestCallerFor,
  seedBudgetItem,
  seedBudgetProfile,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerformanceAccount,
  seedPerson,
  seedSavingsGoal,
  seedStandardDataset,
} from "./setup";
import { eq } from "drizzle-orm";
import { SK_ACTIVE_RETIREMENT_PROFILE_ID } from "@/lib/constants/settings-keys";
import {
  computeJobNetPayPerCheck,
  requireJobNetPay,
} from "@/server/services/paycheck/job-net-pay";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "@/lib/db/schema-sqlite";
import { buildEnginePayload } from "@/server/services/projection/engine-payload/build-engine-payload";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import { openingTotals } from "@/lib/pure/accounts/opening-totals";
import {
  accumulationOverrideArraySchema,
  prepareEngineInput,
} from "@/server/services/projection/projection-run";
import { contributionRouter } from "@/server/routers/contribution";
import { contributionProfileRouter } from "@/server/routers/contribution-profiles";
import { paycheckRouter } from "@/server/routers/paycheck";
import { projectionRouter } from "@/server/routers/projection";
import { retirementRouter } from "@/server/routers/retirement";
import { salaryProfileRouter } from "@/server/routers/salary-profiles";
import { savingsRouter } from "@/server/routers/savings";
import { taxBucketsRouter } from "@/server/routers/tax-buckets";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
  contributionProfile: contributionProfileRouter,
  paycheck: paycheckRouter,
  projection: projectionRouter,
  retirement: retirementRouter,
  salaryProfile: salaryProfileRouter,
  savings: savingsRouter,
  taxBuckets: taxBucketsRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
}));
// The strategy comparison's Simulations run in this thread, 5 trials each:
// these tests read its notes, never a rate (projection-coverage's pattern).
vi.mock("@/server/services/simulation/monte-carlo-worker-client", async () => {
  const { calculateMonteCarlo } =
    await import("@/lib/pure/simulation/monte-carlo");
  return {
    runMonteCarloOffThread: async (
      input: Parameters<typeof calculateMonteCarlo>[0],
    ) => calculateMonteCarlo({ ...input, numTrials: 5 }),
    getMonteCarloProgress: () => null,
  };
});

type Ctx = Awaited<ReturnType<typeof createTestCaller>>;

/** The standard household (a $100,000 401k) with retirement settings. */
function seedHousehold(db: BetterSQLite3Database<typeof schema>) {
  const ids = seedStandardDataset(db);
  // The first profile, active, with the person's own row holding their raise rate.
  const { id: profileId } = db
    .insert(schema.retirementProfiles)
    .values({ name: "Invented Plan" })
    .returning({ id: schema.retirementProfiles.id })
    .get();
  db.insert(schema.appSettings)
    .values({ key: SK_ACTIVE_RETIREMENT_PROFILE_ID, value: profileId })
    .run();
  db.insert(schema.retirementProfilePeople)
    .values({
      profileId,
      personId: ids.personId,
      retirementAge: 65,
      endAge: 90,
      salaryAnnualIncrease: "0.02",
    })
    .run();
  db.insert(schema.retirementSettings)
    .values({
      profileId,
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
  db.insert(schema.returnRateTable)
    .values({ age: 35, rateOfReturn: "0.07" })
    .run();
  return ids;
}

/** A performance account of a type this version doesn't know. */
function seedUnknownAccount(
  db: BetterSQLite3Database<typeof schema>,
  personId: number,
) {
  return seedPerformanceAccount(db, {
    accountType: "future_type",
    accountLabel: "Future Plan",
    displayName: "Future Plan",
    ownerPersonId: personId,
  });
}

/** The notes beside the Retirement page's strategy comparison. */
async function comparisonNotes(ctx: Ctx) {
  const comparison = await ctx.caller.projection.computeStrategyComparison();
  const notes = "notes" in comparison ? comparison.notes : undefined;
  if (!notes) throw new Error("no notes in the comparison");
  return notes;
}

/** The notes beside the Relocation tool's projection, between two budgets. */
async function relocationNotes(ctx: Ctx) {
  const currentProfileId = await seedBudgetProfile(ctx.db, "Current City");
  seedBudgetItem(ctx.db, currentProfileId, { amounts: [2000] });
  const relocationProfileId = await seedBudgetProfile(ctx.db, "New City");
  seedBudgetItem(ctx.db, relocationProfileId, { amounts: [1500] });
  const result = await ctx.caller.projection.computeRelocationFiProjection({
    currentProfileId,
    currentBudgetColumn: 0,
    relocationProfileId,
    relocationBudgetColumn: 0,
  });
  const notes = result && "notes" in result ? result.notes : undefined;
  if (!notes) throw new Error("no notes in the relocation projection");
  return notes;
}

/** The notes beside the Social Security claiming sweep (the Profiles page's
 *  Retirement tab), for this person. */
async function sweepNotes(ctx: Ctx, personId: number) {
  const sweep = await ctx.caller.projection.computeSocialSecurityClaimingSweep({
    personId,
    pia: 30000,
  });
  const notes = "notes" in sweep ? sweep.notes : undefined;
  if (!notes) throw new Error("no notes in the claiming sweep");
  return notes;
}

/** The notes beside the Retirement page's stress test. */
async function stressNotes(ctx: Ctx) {
  const stress = await ctx.caller.projection.computeStressTest();
  const notes = "notes" in stress ? stress.notes : undefined;
  if (!notes) throw new Error("no notes in the stress test");
  return notes;
}

/** The notes beside the withdrawal bracket optimizer (the Profiles page's
 *  Retirement tab, TaxesSection, shows them under its recommendation). */
async function optimizerNotes(ctx: Ctx) {
  const optimizer =
    await ctx.caller.projection.computeWithdrawalBracketOptimizer({});
  const notes = "notes" in optimizer ? optimizer.notes : undefined;
  if (!notes) throw new Error("no notes in the bracket optimizer");
  return notes;
}

/** The notes beside the Tax Optimization page's tax projection. */
async function taxProjectionNotes(ctx: Ctx) {
  const taxes = await ctx.caller.projection.computeTaxProjection({});
  const notes = "notes" in taxes ? taxes.notes : undefined;
  if (!notes) throw new Error("no notes in the tax projection");
  return notes;
}

/** The notes beside Coast FIRE (the dashboard's Retirement card and the
 *  Contributions page's Coast FIRE note). */
async function coastFireNotes(ctx: Ctx) {
  const coastFire = await ctx.caller.projection.computeCoastFire({});
  const notes = "notes" in coastFire ? coastFire.notes : undefined;
  if (!notes) throw new Error("no notes in Coast FIRE");
  return notes;
}

const ROW_NOTE =
  'Future Plan is saved as account type "future_type", which this version doesn\'t know, so the projection and Tax Buckets leave out its $40,000. Update Ledgr or change its account type.';

describe("a snapshot row of an account type this version doesn't know", () => {
  let ctx: Ctx;
  let personId: number;

  beforeAll(async () => {
    ctx = await createTestCaller();
    const ids = seedHousehold(ctx.db);
    personId = ids.personId;
    const snapId = ids.snapId;
    ctx.db
      .insert(schema.portfolioAccounts)
      .values({
        snapshotId: snapId,
        performanceAccountId: seedUnknownAccount(ctx.db, personId),
        amount: "40000",
        taxType: "preTax",
        institution: "Fidelity",
        accountType: "future_type",
        ownerPersonId: personId,
        parentCategory: "Retirement",
      })
      .run();
  });
  afterAll(() => ctx.cleanup());

  it("the projection leaves it out and says so", async () => {
    const data = await fetchRetirementData(ctx.rawDb);
    const payload = await buildEnginePayload(ctx.rawDb, data, {
      asOf: new Date(),
    });
    expect(payload!.portfolioTotal).toBe(100000);
    const { balances } = openingTotals(
      payload!.baseEngineInput.individualAccounts,
    );
    expect(balances.preTax).toBe(100000);
    const response = await ctx.caller.projection.computeProjection({});
    expect(response.result!.warnings).toContain(ROW_NOTE);
  });

  it("the strategy comparison names it too", async () => {
    expect(await comparisonNotes(ctx)).toEqual([ROW_NOTE]);
  });

  it("the Relocation tool names it too", async () => {
    expect(await relocationNotes(ctx)).toEqual([ROW_NOTE]);
  });

  it("the Social Security claiming sweep names it too", async () => {
    expect(await sweepNotes(ctx, personId)).toEqual([ROW_NOTE]);
  });

  it("the stress test names it too", async () => {
    expect(await stressNotes(ctx)).toEqual([ROW_NOTE]);
  });

  it("the bracket optimizer names it too", async () => {
    expect(await optimizerNotes(ctx)).toEqual([ROW_NOTE]);
  });

  it("the Tax Optimization page's tax projection names it too", async () => {
    expect(await taxProjectionNotes(ctx)).toEqual([ROW_NOTE]);
  });

  it("Coast FIRE names it too", async () => {
    expect(await coastFireNotes(ctx)).toEqual([ROW_NOTE]);
  });

  it("Tax Buckets leaves it out and names it", async () => {
    const response = await ctx.caller.taxBuckets.computeBreakdown();
    expect(response.portfolioByTaxType.preTax).toBe(100000);
    expect(response.accounts.map((a) => a.balance)).toEqual([100000]);
    expect(response.unknownTypeNotes).toEqual([ROW_NOTE]);
  });
});

describe("a contribution account of an account type this version doesn't know", () => {
  let ctx: Ctx;
  let contributionProfileId: number;
  let unknownId: number;
  const NOTE =
    'Future Plan is saved as account type "future_type", which this version doesn\'t know, so its contributions are left out. Update Ledgr to a version that knows this type.';

  beforeAll(async () => {
    ctx = await createTestCaller();
    const { personId, jobId, perfAcctId } = seedHousehold(ctx.db);
    const known = seedContributionAccount(ctx.db, {
      personId,
      jobId,
      performanceAccountId: perfAcctId,
    });
    unknownId = seedContributionAccount(ctx.db, {
      accountType: "future_type",
      personId,
      jobId,
      performanceAccountId: seedUnknownAccount(ctx.db, personId),
    });
    const tenPercent = {
      contributionValue: "0.10",
      contributionMethod: "percent_of_salary",
    };
    contributionProfileId = seedContributionProfile(ctx.db, {
      contributionActiveFields: {
        contributionAccounts: {
          [String(known)]: tenPercent,
          [String(unknownId)]: tenPercent,
        },
      },
    });
  });
  afterAll(() => ctx.cleanup());

  it("the projection runs on the known accounts and says so", async () => {
    const data = await fetchRetirementData(ctx.rawDb, {
      contributionProfileId,
    });
    const payload = await buildEnginePayload(ctx.rawDb, data, {
      asOf: new Date(),
    });
    expect(payload!.contributionSpecs.map((s) => s.category)).toEqual(["401k"]);
    const response = await ctx.caller.projection.computeProjection({
      selection: { contribution: contributionProfileId },
    });
    expect(response.result!.warnings).toContain(NOTE);
  });

  it("the Contributions page runs on the known accounts and names it once", async () => {
    const summary = await ctx.caller.contribution.computeSummary({
      contributionProfileId,
    });
    expect(summary.unknownTypeNotes).toEqual([NOTE]);
    // Coast FIRE's notes on the same page carry the same text, which the
    // page's CoastFireNote leaves out (shownBelow): one note per account.
    const coastFire = await ctx.caller.projection.computeCoastFire({});
    const coastFireNotes = "notes" in coastFire ? coastFire.notes : [];
    expect(
      coastFireNotes.filter((n) => !summary.unknownTypeNotes.includes(n)),
    ).not.toContain(NOTE);
  });

  it("the Paycheck page runs on the known accounts and says so", async () => {
    const summary = await ctx.caller.paycheck.computeSummary({
      contributionProfileId,
    });
    expect(summary.unknownTypeNotes).toEqual([NOTE]);
  });

  it("the Contribution Profiles list and detail total the known accounts only", async () => {
    const totals = async () =>
      (await ctx.caller.contributionProfile.list()).find(
        (p) => p.id === contributionProfileId,
      )!.summary.annualContributions;
    const withUnknown = await totals();
    expect(withUnknown).toBeGreaterThan(0);
    await expect(
      ctx.caller.contributionProfile.getById({ id: contributionProfileId }),
    ).resolves.toBeTruthy();
    // The same total with the unknown account's entry gone.
    ctx.db
      .update(schema.contributionAccounts)
      .set({ isActive: false })
      .where(eq(schema.contributionAccounts.id, unknownId))
      .run();
    expect(await totals()).toBe(withUnknown);
    ctx.db
      .update(schema.contributionAccounts)
      .set({ isActive: true })
      .where(eq(schema.contributionAccounts.id, unknownId))
      .run();
  });

  it("a profile save keeps the unknown account's entry", async () => {
    await ctx.caller.contributionProfile.update({
      id: contributionProfileId,
      name: "Renamed",
    });
    const [row] = ctx.db
      .select()
      .from(schema.contributionProfiles)
      .where(eq(schema.contributionProfiles.id, contributionProfileId))
      .all();
    expect(
      (
        row!.contributionActiveFields as {
          contributionAccounts: Record<string, unknown>;
        }
      ).contributionAccounts[String(unknownId)],
    ).toBeDefined();
  });
});

describe("a job's net pay with an account of a type this version doesn't know", () => {
  /** The active Salary Profile's routing for the job, as stored. */
  function storedRouting(ctx: Ctx, jobId: number) {
    const [profile] = ctx.db.select().from(schema.salaryProfiles).all();
    const salaries = profile!.salaries as Record<
      string,
      { extraPaycheckRouting?: { baseNetPayPerCheck?: number } | null }
    >;
    return salaries[String(jobId)]?.extraPaycheckRouting ?? null;
  }
  const REFUSAL =
    "Future Plan is saved as account type \"future_type\", which this version doesn't know, so its paycheck deduction can't be counted and the net pay per check isn't saved. Update Ledgr to a version that knows this type.";

  it("names it, the routing saves refuse, and a salary save keeps the stored net pay", async () => {
    const ctx = await createTestCaller(adminSession);
    try {
      const personId = await seedPerson(ctx.db, "Routing Person");
      const jobId = seedJob(ctx.db, personId, {
        payPeriod: "biweekly",
        payWeek: "even",
        anchorPayDate: "2026-01-02",
      });
      const goalId = seedSavingsGoal(ctx.db);
      const rules = [
        { from: "2026-01", to: null, splits: [{ goalId, pct: 100 }] },
      ];
      await ctx.caller.savings.extraPaycheckRouting.save({ jobId, rules });
      const stored = storedRouting(ctx, jobId)!.baseNetPayPerCheck;
      expect(stored).toBeGreaterThan(0);

      seedContributionAccount(ctx.db, {
        accountType: "future_type",
        personId,
        jobId,
        performanceAccountId: seedUnknownAccount(ctx.db, personId),
      });
      const pay = requireJobNetPay(
        await computeJobNetPayPerCheck(ctx.rawDb, jobId, new Date()),
      );
      expect(pay.unstorableNotes).toEqual([REFUSAL]);
      await expect(
        ctx.caller.savings.extraPaycheckRouting.save({ jobId, rules }),
      ).rejects.toThrow(REFUSAL);
      await expect(
        ctx.caller.savings.extraPaycheckRouting.saveGrowth({
          jobId,
          yearlyGrowth: {},
        }),
      ).rejects.toThrow(REFUSAL);

      const [profile] = ctx.db.select().from(schema.salaryProfiles).all();
      await expect(
        ctx.caller.salaryProfile.update({
          id: profile!.id,
          salaries: profile!.salaries as never,
        }),
      ).resolves.toBeTruthy();
      expect(storedRouting(ctx, jobId)!.baseNetPayPerCheck).toBe(stored);
    } finally {
      ctx.cleanup();
    }
  });
});

describe("saved settings naming an account type this version doesn't know", () => {
  let ctx: Ctx;
  let personId: number;
  const left = (setting: string) =>
    `Account type "future_type", which this version doesn't know, is left out of ${setting}. Update Ledgr or change that setting.`;

  beforeAll(async () => {
    ctx = await createTestCaller();
    personId = seedHousehold(ctx.db).personId;
    ctx.db
      .update(schema.retirementSettings)
      .set({
        // Waterfall in the household's own order (the overlay would draw
        // in the default order).
        withdrawalRoutingMode: "waterfall",
        rothBracketOverlay: false,
        withdrawalOrder: ["future_type", "401k", "brokerage"],
        withdrawalSplits: { future_type: 0.3, "401k": 0.7 },
      })
      .run();
    // Written outside the app (the save path refuses these sets).
    ctx.db
      .insert(schema.projectionOverrides)
      .values([
        {
          overrideType: "accumulation",
          overrides: [
            {
              year: 2040,
              accountOrder: ["future_type", "401k"],
              accountSplits: { future_type: 0.5, "401k": 0.5 },
              // Two equal lump sums to it: both are counted in the note.
              lumpSums: [
                { amount: 5000, targetAccount: "future_type" },
                { amount: 3000, targetAccount: "401k" },
                { amount: 5000, targetAccount: "future_type" },
              ],
            },
          ],
        },
        {
          overrideType: "decumulation",
          overrides: [
            {
              year: 2060,
              // Emptied by the drop: the row sets no order.
              withdrawalOrder: ["future_type"],
              withdrawalSplits: { future_type: 0.5, "401k": 0.5 },
              withdrawalAccountCaps: { future_type: 1000 },
              withdrawalTaxPreference: { future_type: "roth", "401k": "roth" },
              lumpSums: [{ amount: 1234.56, targetAccount: "future_type" }],
            },
          ],
        },
      ])
      .run();
  });
  afterAll(() => ctx.cleanup());

  it("the engine input drops it and keeps the rest", async () => {
    const data = await fetchRetirementData(ctx.rawDb);
    const payload = await buildEnginePayload(ctx.rawDb, data, {
      asOf: new Date(),
    });
    const input = await prepareEngineInput(ctx.rawDb, payload!, {
      decumulationDefaults: { withdrawalTaxPreference: {} },
    });
    expect(input.decumulationDefaults.withdrawalOrder).toEqual([
      "401k",
      "brokerage",
    ]);
    // Read as stored, as before; the router scales the 70% left to the
    // year's need (splitShares).
    expect(input.decumulationDefaults.withdrawalSplits).toEqual({
      "401k": 0.7,
    });
    expect(input.accumulationOverrides).toEqual([
      {
        year: 2040,
        accountOrder: ["401k"],
        accountSplits: { "401k": 0.5 },
        lumpSums: [{ amount: 3000, targetAccount: "401k" }],
      },
    ]);
    expect(input.decumulationOverrides).toEqual([
      {
        year: 2060,
        withdrawalSplits: { "401k": 0.5 },
        withdrawalAccountCaps: {},
        withdrawalTaxPreference: { "401k": "roth" },
        lumpSums: [],
      },
    ]);
  });

  it("the projection runs and names each one", async () => {
    const response = await ctx.caller.projection.computeProjection({});
    expect(response.result!.warnings).toEqual(
      expect.arrayContaining([
        left("the saved withdrawal order"),
        left("the saved withdrawal splits"),
        left("Changes by year for 2040"),
        '2 lump sums totalling $10,000 in Changes by year for 2040 go to account type "future_type", which this version doesn\'t know, so the projection leaves them out. Update Ledgr or change those lump sums.',
        left("Changes by year for 2060"),
        'A lump sum of $1,235 in Changes by year for 2060 goes to account type "future_type", which this version doesn\'t know, so the projection leaves it out. Update Ledgr or change that lump sum.',
      ]),
    );
    // The Retirement page shows the saved routing as the projection reads it.
    if (!("settings" in response)) throw new Error("no settings");
    expect(response.settings.withdrawalOrder).toEqual(["401k", "brokerage"]);
    expect(response.settings.withdrawalSplits).toEqual({ "401k": 0.7 });
  });

  /** Each saved setting's note is there, and no note twice. */
  function expectEachNamedOnce(notes: string[]) {
    expect(notes).toEqual(
      expect.arrayContaining([
        left("the saved withdrawal order"),
        left("the saved withdrawal splits"),
        left("Changes by year for 2040"),
        left("Changes by year for 2060"),
      ]),
    );
    expect(new Set(notes).size).toBe(notes.length);
  }

  it("the strategy comparison names each one, once", async () => {
    expectEachNamedOnce(await comparisonNotes(ctx));
  });

  it("the Relocation tool names each one, once", async () => {
    expectEachNamedOnce(await relocationNotes(ctx));
  });

  it("the Social Security claiming sweep names each one, once", async () => {
    expectEachNamedOnce(await sweepNotes(ctx, personId));
  });

  it("the stress test names each one, once", async () => {
    expectEachNamedOnce(await stressNotes(ctx));
  });

  it("the bracket optimizer names each one, once", async () => {
    expectEachNamedOnce(await optimizerNotes(ctx));
  });

  it("the Tax Optimization page's tax projection names each one, once", async () => {
    expectEachNamedOnce(await taxProjectionNotes(ctx));
  });

  it("Coast FIRE names each one, once", async () => {
    expectEachNamedOnce(await coastFireNotes(ctx));
  });

  it("percentage routing draws the year's need from the splits left", async () => {
    const response = await ctx.caller.projection.computeProjection({
      decumulationDefaults: {
        withdrawalRoutingMode: "percentage",
        withdrawalTaxPreference: {},
      },
    });
    expect(response.result!.warnings).toContain(
      left("the saved withdrawal splits"),
    );
    // Before the 2060 row's own splits, each retired year says so.
    const retiredYears = response.result!.projectionByYear.filter(
      (y) => y.phase === "decumulation" && y.year < 2060,
    );
    expect(retiredYears.length).toBeGreaterThan(0);
    for (const y of retiredYears)
      expect(y.warnings).toContainEqual(
        expect.stringContaining("Withdrawal splits sum to 70%, not 100%"),
      );
  });

  it("a withdrawal order the page sends wins, so the saved one goes unnamed", async () => {
    const response = await ctx.caller.projection.computeProjection({
      decumulationDefaults: {
        withdrawalOrder: ["401k", "brokerage"],
        withdrawalTaxPreference: {},
      },
    });
    expect(response.result!.warnings).not.toContain(
      left("the saved withdrawal order"),
    );
    expect(response.result!.warnings).toContain(
      left("the saved withdrawal splits"),
    );
  });
});

describe("a saved lump sum to a parent category this version doesn't know", () => {
  let ctx: Ctx;

  beforeAll(async () => {
    ctx = await createTestCaller();
    seedHousehold(ctx.db);
    // Written outside the app (the save path refuses this set).
    ctx.db
      .insert(schema.projectionOverrides)
      .values({
        overrideType: "accumulation",
        overrides: [
          {
            year: 2040,
            accountOrder: ["401k"],
            lumpSums: [
              {
                amount: 4000,
                targetAccount: "401k",
                targetParentCategory: "Future Money",
              },
              { amount: 3000, targetAccount: "401k" },
            ],
          },
        ],
      })
      .run();
  });
  afterAll(() => ctx.cleanup());

  it("the engine input leaves that lump sum out and keeps the rest of the set", async () => {
    const data = await fetchRetirementData(ctx.rawDb);
    const payload = await buildEnginePayload(ctx.rawDb, data, {
      asOf: new Date(),
    });
    const input = await prepareEngineInput(ctx.rawDb, payload!, {
      decumulationDefaults: { withdrawalTaxPreference: {} },
    });
    expect(input.accumulationOverrides).toEqual([
      {
        year: 2040,
        accountOrder: ["401k"],
        lumpSums: [{ amount: 3000, targetAccount: "401k" }],
      },
    ]);
  });

  it("the projection names the year, the parent category and the amount", async () => {
    const response = await ctx.caller.projection.computeProjection({});
    expect(response.result!.warnings).toContain(
      'A lump sum of $4,000 in Changes by year for 2040 goes to parent category "Future Money", which this version doesn\'t know, so the projection leaves it out. Update Ledgr or change that lump sum.',
    );
  });
});

describe("a saved savings order naming only an account type this version doesn't know", () => {
  /** The household's projection by year, with `overrides` saved first. */
  async function projectionByYear(overrides?: Record<string, unknown>[]) {
    const ctx = await createTestCaller();
    try {
      seedHousehold(ctx.db);
      if (overrides)
        ctx.db
          .insert(schema.projectionOverrides)
          .values({ overrideType: "accumulation", overrides })
          .run();
      const { result } = await ctx.caller.projection.computeProjection({});
      return result!;
    } finally {
      ctx.cleanup();
    }
  }

  it("routes contributions as with no row, and says so", async () => {
    // No contribution accounts: the savings order routes each year's saving.
    const without = await projectionByYear();
    const withRow = await projectionByYear([
      { year: 2030, accountOrder: ["future_type"] },
    ]);
    expect(withRow.projectionByYear).toEqual(without.projectionByYear);
    expect(withRow.warnings).toContain(
      `Account type "future_type", which this version doesn't know, is left out of Changes by year for 2030. Update Ledgr or change that setting.`,
    );
  });
});

describe("the saved sets the editors read and save, naming an account type this version doesn't know", () => {
  let ctx: Ctx;
  // A newer Ledgr's row (the save path refuses it): an order entry, a split
  // and a lump sum for a type this version doesn't know, beside known ones.
  const newerRow = {
    year: 2030,
    accountOrder: ["future_type", "401k"],
    accountSplits: { future_type: 0.5, "401k": 0.5 },
    lumpSums: [
      { amount: 5000, targetAccount: "future_type" },
      { amount: 3000, targetAccount: "401k" },
    ],
  };
  const event = (id: string, targetAccount: string) => ({
    id,
    year: "2031",
    amount: "2500",
    targetAccount,
    targetAccountName: "",
    targetOwnerName: "",
    taxType: "",
    label: "",
  });
  const unknownEvent = event("a", "future_type");
  const known2035 = { year: 2035, contributionRate: 0.1 };

  /** One kind's set as stored. */
  const stored = (overrideType: string) =>
    ctx.db
      .select()
      .from(schema.projectionOverrides)
      .all()
      .find((r) => r.overrideType === overrideType)?.overrides;
  const store = (overrideType: string, overrides: Record<string, unknown>[]) =>
    ctx.db
      .insert(schema.projectionOverrides)
      .values({ overrideType, overrides })
      .onConflictDoUpdate({
        target: schema.projectionOverrides.overrideType,
        set: { overrides },
      })
      .run();

  beforeAll(async () => {
    ctx = await createTestCaller();
    seedHousehold(ctx.db);
  });
  afterAll(() => ctx.cleanup());

  it("get serves the rows as the projection reads them, and listUnknownTypeNotes names what it leaves out", async () => {
    store("accumulation", [newerRow, known2035]);
    store("brokerage", [unknownEvent, event("b", "brokerage")]);
    const { get, listUnknownTypeNotes } =
      ctx.caller.retirement.projectionOverrides;
    const rows = await get({ overrideType: "accumulation" });
    expect(rows).toEqual([
      {
        year: 2030,
        accountOrder: ["401k"],
        accountSplits: { "401k": 0.5 },
        lumpSums: [{ amount: 3000, targetAccount: "401k" }],
      },
      known2035,
    ]);
    expect(
      await listUnknownTypeNotes({ overrideType: "accumulation" }),
    ).toEqual([
      'Account type "future_type", which this version doesn\'t know, is left out of Changes by year for 2030. Update Ledgr or change that setting.',
      'A lump sum of $5,000 in Changes by year for 2030 goes to account type "future_type", which this version doesn\'t know, so the projection leaves it out. Update Ledgr or change that lump sum.',
    ]);
    expect(await get({ overrideType: "brokerage" })).toEqual([
      event("b", "brokerage"),
    ]);
    expect(await listUnknownTypeNotes({ overrideType: "brokerage" })).toEqual([
      'A planned event of $2,500 in 2031 goes to account type "future_type", which this version doesn\'t know, so this page leaves it out and keeps it saved. Update Ledgr to see or change it.',
    ]);
    // The Brokerage page sends these rows with its projection request, which
    // the stored rows failed.
    const response = await ctx.caller.projection.computeProjection({
      accumulationOverrides: accumulationOverrideArraySchema.parse(rows),
    });
    expect(response.result).not.toBeNull();
  });

  it("an edit to another year keeps the stored entries for it", async () => {
    store("accumulation", [newerRow, known2035]);
    // The set as this version can send it: without the unknown type.
    const edited = [
      {
        year: 2030,
        accountOrder: ["401k"],
        accountSplits: { "401k": 0.5 },
        lumpSums: [{ amount: 3000, targetAccount: "401k" }],
      },
      { year: 2035, contributionRate: 0.2 },
    ];
    const saved = await ctx.caller.retirement.projectionOverrides.save({
      overrideType: "accumulation",
      overrides: edited,
    });
    // The stored row, as before, with the notes beside it.
    expect(saved).toMatchObject({
      overrideType: "accumulation",
      overrides: stored("accumulation"),
      unknownTypeNotes: [],
    });
    expect(stored("accumulation")).toEqual([
      {
        ...newerRow,
        // The lump sum to the unknown type goes back after the row's own.
        lumpSums: [
          { amount: 3000, targetAccount: "401k" },
          { amount: 5000, targetAccount: "future_type" },
        ],
      },
      { year: 2035, contributionRate: 0.2 },
    ]);
  });

  it("deleting their row drops them, and the save names what went", async () => {
    store("accumulation", [newerRow, known2035]);
    const saved = await ctx.caller.retirement.projectionOverrides.save({
      overrideType: "accumulation",
      overrides: [known2035],
    });
    expect(saved).toMatchObject({
      overrideType: "accumulation",
      overrides: [known2035],
      unknownTypeNotes: [
        'Deleting Changes by year for 2030 also deleted what it set for account type "future_type", which this version doesn\'t know.',
        'Deleting Changes by year for 2030 also deleted its lump sum of $5,000 to account type "future_type", which this version doesn\'t know.',
      ],
    });
    expect(stored("accumulation")).toEqual([known2035]);
  });

  it("the Brokerage page's save and clear keep an event to such a type", async () => {
    store("brokerage", [unknownEvent, event("b", "brokerage")]);
    const { save, clear } = ctx.caller.retirement.projectionOverrides;
    await save({
      overrideType: "brokerage",
      overrides: [event("c", "brokerage")],
    });
    expect(stored("brokerage")).toEqual([
      event("c", "brokerage"),
      unknownEvent,
    ]);
    expect(await clear({ overrideType: "brokerage" })).toEqual({
      unknownTypeNotes: [],
    });
    expect(stored("brokerage")).toEqual([unknownEvent]);
  });

  it("clearing a Changes by year set with such entries names what went", async () => {
    store("decumulation", [
      { year: 2060, withdrawalOrder: ["future_type", "401k"] },
    ]);
    const cleared = await ctx.caller.retirement.projectionOverrides.clear({
      overrideType: "decumulation",
    });
    expect(cleared.unknownTypeNotes).toEqual([
      'Deleting Changes by year for 2060 also deleted what it set for account type "future_type", which this version doesn\'t know.',
    ]);
    expect(stored("decumulation")).toBeUndefined();
  });

  it("saving an empty set stores it, as before, with the entries kept", async () => {
    store("decumulation", [
      { year: 2060, withdrawalOrder: ["future_type", "401k"] },
      { year: 2061, withdrawalOrder: ["401k"] },
    ]);
    const saved = await ctx.caller.retirement.projectionOverrides.save({
      overrideType: "decumulation",
      overrides: [],
    });
    expect(saved).toMatchObject({
      overrideType: "decumulation",
      overrides: [],
    });
    expect(saved.unknownTypeNotes).toHaveLength(1);
    expect(stored("decumulation")).toEqual([]);
  });
});
