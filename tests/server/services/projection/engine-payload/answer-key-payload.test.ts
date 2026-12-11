/**
 * Answer key, the engine payload: cases whose fault is in the server's
 * build of the engine input (`src/server/services/projection/engine-payload/build-engine-payload.ts`
 * and the helpers it calls), so they're run through it on a seeded test
 * database, then (where the figure is a projected one) through
 * `calculateProjection`. Sources: the November review's
 * `rebuild/engine-verdicts.md` (E8, S1) and `spending-terms-trace.md`
 * (T4, T6), as collected in the draft answer key
 * (the private answer key, § Engine, and § "Re-run on
 * `24bae33b`": E8 fails in the server cap pass, so the engine alone, fed
 * 36,000, passes), and the owner's decision D3 with J26 (engine/D3: the
 * retirement month comes from a job's end date, which the payload reads).
 *
 * Households are invented and seeded here. The clock and the snapshot
 * (the payload's as-of date) are 2026-01-01, so 2026 is a whole year and
 * the 2026 tax file applies; one return rate, 5%, at every age.
 *
 * The Retirement budget lives on the Retirement Profile
 * (`retirement_profiles.retirement_budget_*`), so T4 seeds it there.
 */
import "../../../../routers/setup-mocks";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { and, eq } from "drizzle-orm";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { buildEnginePayload } from "@/server/services/projection/engine-payload/build-engine-payload";
import { fetchRetirementData } from "@/server/services/projection/engine-payload/load";
import { calculateProjection } from "@/lib/pure/engine";
import { buildDecumulationDefaults } from "@/server/services/projection/projection-run";
import {
  SK_ACTIVE_RETIREMENT_PROFILE_ID,
  SK_ACTIVE_SALARY_PROFILE_ID,
} from "@/lib/constants/settings-keys";
import { cents } from "../../../../fixtures/answer-key";
import {
  createTestCallerFor,
  seedAppSetting,
  seedBudgetItem,
  seedBudgetProfile,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerformanceAccount,
  seedSalaryProfile,
} from "../../../../routers/setup";
import type { SalaryEntry } from "@/lib/db/shapes/salary-entry-defaults";
import type { Db } from "@/lib/db";

// The test reads the database handles only, so it needs no routers.
const createTestCaller = createTestCallerFor({});

type SqliteDb = BetterSQLite3Database<typeof sqliteSchema>;

/** The household's Projection, from the payload as a router runs it (the
 *  saved decumulation settings, no client overrides, no changes by year). */
async function projectFromPayload(appDb: Db, contributionProfileId: number) {
  const data = await fetchRetirementData(appDb, { contributionProfileId });
  const payload = (await buildEnginePayload(appDb, data, {
    asOf: new Date(),
  }))!;
  return calculateProjection({
    ...payload.baseEngineInput,
    decumulationDefaults: buildDecumulationDefaults(
      payload.settings,
      { withdrawalTaxPreference: {} },
      payload.distributionTaxRates,
    ),
    accumulationOverrides: [],
    decumulationOverrides: [],
  }).projectionByYear;
}

/** A test database; each test fixes the clock at 2026-01-01. */
async function freshDb(): Promise<{
  db: SqliteDb;
  appDb: Db;
  cleanup: () => void;
}> {
  const ctx = await createTestCaller();
  // One return rate, 5% at every age (the Projection needs one).
  ctx.db
    .insert(sqliteSchema.returnRateTable)
    .values({ age: 0, rateOfReturn: "0.05" })
    .run();
  return { db: ctx.db, appDb: ctx.rawDb, cleanup: ctx.cleanup };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

/** The household's one Retirement profile, made active the first time. */
function firstProfile(db: SqliteDb): number {
  const held = db.select().from(sqliteSchema.retirementProfiles).get();
  if (held) return held.id;
  const { id } = db
    .insert(sqliteSchema.retirementProfiles)
    .values({ name: "Invented Plan" })
    .returning({ id: sqliteSchema.retirementProfiles.id })
    .get();
  db.insert(sqliteSchema.appSettings)
    .values({ key: SK_ACTIVE_RETIREMENT_PROFILE_ID, value: id })
    .run();
  return id;
}

/** A person with a Retirement settings row and their own row (a 3% raise)
 *  in the profile; the first is primary. */
function person(
  db: SqliteDb,
  name: string,
  dateOfBirth: string,
  primary: boolean,
): number {
  const id = db
    .insert(sqliteSchema.people)
    .values({ name, dateOfBirth, isPrimaryUser: primary })
    .returning({ id: sqliteSchema.people.id })
    .get().id;
  const profileId = firstProfile(db);
  db.insert(sqliteSchema.retirementProfilePeople)
    .values({
      profileId,
      personId: id,
      retirementAge: 65,
      endAge: 95,
      salaryAnnualIncrease: "0.03",
    })
    .run();
  db.insert(sqliteSchema.retirementSettings)
    .values({
      profileId,
      personId: id,
      retirementAge: 65,
      endAge: 95,
      returnAfterRetirement: "0.04",
      annualInflation: "0.03",
      withdrawalRate: "0.04",
      socialSecurityMonthly: "0",
      ssStartAge: 67,
      filingStatus: "Single",
    })
    .run();
  return id;
}

/** One account in a snapshot dated 2026-01-01 (the payload's as-of date is the latest snapshot's). */
function holding(
  db: SqliteDb,
  a: {
    ownerPersonId: number;
    accountType: string;
    parentCategory: "Retirement" | "Portfolio";
    taxType: "preTax" | "taxFree" | "afterTax";
    amount: number;
    label: string;
  },
): number {
  const perfId = seedPerformanceAccount(db, {
    accountType: a.accountType,
    parentCategory: a.parentCategory,
    ownerPersonId: a.ownerPersonId,
    accountLabel: a.label,
  });
  const snap =
    db.select().from(sqliteSchema.portfolioSnapshots).get() ??
    db
      .insert(sqliteSchema.portfolioSnapshots)
      .values({ snapshotDate: "2026-01-01" })
      .returning()
      .get();
  db.insert(sqliteSchema.portfolioAccounts)
    .values({
      snapshotId: snap.id,
      performanceAccountId: perfId,
      amount: String(a.amount),
      taxType: a.taxType,
      institution: "Fidelity",
      accountType: a.accountType,
      parentCategory: a.parentCategory,
      ownerPersonId: a.ownerPersonId,
    })
    .run();
  return perfId;
}

/** A Contribution Profile giving each account a fixed amount a year. */
function fixedContributions(
  db: SqliteDb,
  annual: Record<number, number>,
): number {
  const contributionAccounts = Object.fromEntries(
    Object.entries(annual).map(([id, v]) => [
      id,
      { contributionValue: String(v), contributionMethod: "fixed_annual" },
    ]),
  );
  return seedContributionProfile(db, {
    name: "Answer key",
    contributionActiveFields: { contributionAccounts },
  });
}

describe("answer key: the Retirement budget every screen runs on (spending-terms trace)", () => {
  // One person, born 1965, a $150,000 job and a 401(k) of 500,000. Budget
  // 10,000 a month = 120,000 a year (the active Budget profile, one
  // column).
  let db: SqliteDb;
  let appDb: Db;
  let cleanup: () => void;
  let budgetProfileId: number;

  beforeAll(async () => {
    ({ db, appDb, cleanup } = await freshDb());
    const id = person(db, "Alex", "1965-06-15", true);
    seedJob(db, id, { annualSalary: "150000", startDate: "2010-01-01" });
    holding(db, {
      ownerPersonId: id,
      accountType: "401k",
      parentCategory: "Retirement",
      taxType: "preTax",
      amount: 500_000,
      label: "Alex 401k",
    });
    budgetProfileId = await seedBudgetProfile(db, "Answer key budget");
    for (const p of db.select().from(sqliteSchema.budgetProfiles).all())
      if (p.id !== budgetProfileId)
        db.update(sqliteSchema.budgetProfiles)
          .set({ isActive: false })
          .where(eq(sqliteSchema.budgetProfiles.id, p.id))
          .run();
    seedBudgetItem(db, budgetProfileId, {
      category: "Essentials",
      subcategory: "Everything",
      amounts: [10_000],
    });
  });
  afterAll(() => cleanup());

  /** What the payload sends, and the Retirement budget the engine then
   *  spends from (`decumulationAnnualExpenses ?? annualExpenses`). */
  const sent = (input: {
    decumulationAnnualExpenses?: number;
    annualExpenses: number;
  }) => ({
    decumulationAnnualExpenses: input.decumulationAnnualExpenses ?? NaN,
    retirementBudget: input.decumulationAnnualExpenses ?? input.annualExpenses,
  });

  describe("engine/T4", () => {
    // Trace #2: the Retirement budget is set to an amount, 90,000, on the
    // Retirement Profile. The Tax Optimization tabs, Tax Buckets "At
    // Retirement", Brokerage, the Social Security explorer, Projection
    // Health and Relocation build the payload without sending it. Decided:
    // one server-side resolver, so each gets `decumulationAnnualExpenses`
    // 90,000, not the Budget's 120,000.
    it("engine/T4 [ENG-03] a payload built with nothing sent spends the profile's 90,000", async () => {
      db.update(sqliteSchema.retirementProfiles)
        .set({ retirementBudgetAmount: "90000" })
        .run();
      try {
        const data = await fetchRetirementData(appDb, {});
        const payload = await buildEnginePayload(appDb, data, {
          asOf: new Date(),
        });
        cents(sent(payload!.baseEngineInput), {
          decumulationAnnualExpenses: 90_000,
          retirementBudget: 90_000,
        });
      } finally {
        db.update(sqliteSchema.retirementProfiles)
          .set({ retirementBudgetAmount: null })
          .run();
      }
    });
  });

  describe("engine/T6", () => {
    // Trace #6: a Retirement budget picked as the same Budget profile and
    // column, so its total equals the Budget's (120,000). Decided (the
    // trace's fix, under the one resolver): it is always sent, so Coast
    // FIRE's need test runs (SM1, owner SM1 C2).
    it("engine/T6 [ENG-03] sent even when it equals the Budget: 120,000", async () => {
      db.update(sqliteSchema.retirementProfiles)
        .set({
          retirementBudgetProfileId: budgetProfileId,
          retirementBudgetColumn: 0,
        })
        .run();
      const data = await fetchRetirementData(appDb, {});
      const payload = await buildEnginePayload(appDb, data, {
        asOf: new Date(),
      });
      db.update(sqliteSchema.retirementProfiles)
        .set({ retirementBudgetProfileId: null, retirementBudgetColumn: null })
        .run();
      const input = payload!.baseEngineInput;
      cents(
        {
          ...sent(input),
          sent: input.decumulationAnnualExpenses === undefined ? 0 : 1,
        },
        {
          sent: 1,
          decumulationAnnualExpenses: 120_000,
          retirementBudget: 120_000,
        },
      );
    });
  });

  describe("budget changes by year", () => {
    // Each Retirement Profile holds its own changes; the payload sends the
    // viewed profile's, whoever typed them.
    it("sends the active Retirement Profile's changes and no other profile's", async () => {
      const first = firstProfile(db);
      const { id: second } = db
        .insert(sqliteSchema.retirementProfiles)
        .values({ name: "Second Plan" })
        .returning({ id: sqliteSchema.retirementProfiles.id })
        .get();
      db.insert(sqliteSchema.retirementBudgetChanges)
        .values([
          {
            profileId: first,
            projectionYear: 2040,
            overrideMonthlyBudget: "4000.00",
          },
          {
            profileId: second,
            projectionYear: 2045,
            overrideMonthlyBudget: "3000.00",
          },
        ])
        .run();
      try {
        const data = await fetchRetirementData(appDb, {});
        const payload = await buildEnginePayload(appDb, data, {
          asOf: new Date(),
        });
        expect(
          payload!.baseEngineInput.budgetOverrides.map((o) => [
            o.year,
            o.value,
          ]),
        ).toEqual([[2040, 4000]]);
      } finally {
        db.delete(sqliteSchema.retirementBudgetChanges).run();
        db.delete(sqliteSchema.retirementProfiles)
          .where(eq(sqliteSchema.retirementProfiles.id, second))
          .run();
      }
    });
  });
});

describe("answer key: over-limit money overflows (verdict E8, decision C4)", () => {
  // Single, born 1979 (47 in 2026, no catch-up), a $130,000 job, a Roth
  // 401(k) (balance 100,000) set to a fixed 36,000 a year. The 2026
  // 401(k) employee limit is 24,500 (`401k_employee_limit`, IRS Notice
  // 2025-67). Decided (C4, DESIGN § Account Categories, retirement scope: "contribution
  // overflow … go to Retirement brokerages"): 24,500 to the 401(k) and
  // 36,000 − 24,500 = 11,500 to a Retirement brokerage, every year. Until
  // C4 the server's cap pass sent the spec as 24,500 alone, so 2026
  // overflow was 0 and the 11,500 was neither saved nor overflowed
  // (verdict E8; key § Re-run); the spec now carries the configured
  // 36,000 (`configured`), which the engine caps itself.
  //
  // 2027: the year's own limit, 25,500 (Notice 2026-66). A fixed 401(k)
  // amount follows its own limit's stored path, 24,500 → 25,500, so the
  // 36,000 is 36,000 × 25,500 ÷ 24,500 = 37,469.39: 11,969.39 overflows.
  async function e8Year(year: number) {
    const { db, appDb, cleanup } = await freshDb();
    try {
      const id = person(db, "Alex", "1979-06-15", true);
      const jobId = seedJob(db, id, {
        annualSalary: "130000",
        startDate: "2010-01-01",
      });
      const perf = holding(db, {
        ownerPersonId: id,
        accountType: "401k",
        parentCategory: "Retirement",
        taxType: "taxFree",
        amount: 100_000,
        label: "Alex Roth 401k",
      });
      const acct = seedContributionAccount(db, {
        personId: id,
        jobId,
        accountType: "401k",
        parentCategory: "Retirement",
        taxTreatment: "tax_free",
        performanceAccountId: perf,
      });
      const contributionProfileId = fixedContributions(db, {
        [acct]: 36_000,
      });
      const y = (await projectFromPayload(appDb, contributionProfileId)).find(
        (r) => r.year === year,
      )!;
      if (y.phase !== "accumulation") throw new Error(`${year} isn't working`);
      // The 401(k)'s own slot: the year's employee total counts the overflow too.
      const the401k = y.slots.find((s) => s.category === "401k");
      return {
        toThe401k: the401k?.employeeContrib ?? 0,
        overflow: y.overflowToBrokerage,
      };
    } finally {
      cleanup();
    }
  }
  describe("engine/E8", () => {
    it("engine/E8 [ENG-12]: year 0 overflows 36,000 − 24,500 = 11,500", async () => {
      cents(await e8Year(2026), { toThe401k: 24_500, overflow: 11_500 });
    });
    it("engine/E8b [ENG-12]: a later year overflows over its own year's limit", async () => {
      cents(await e8Year(2027), { toThe401k: 25_500, overflow: 11_969.39 });
    });
  });
});

describe("answer key: Retirement money when one person funds the other's Portfolio account (verdict S1)", () => {
  // Two people. A (born 1975) has a $100,000 job and a 401(k) of 300,000;
  // A also owns a Portfolio brokerage (50,000, all basis). B (born 1977)
  // has an $80,000 job and saves a fixed 2,428 a year into A's Portfolio
  // brokerage. DESIGN § Account Categories, retirement scope: Retirement money is the
  // Retirement-parented accounts, so `retirementBalance` must equal their
  // sum every year (EY-SC-06), and the Portfolio account shows the 2,428:
  // B's spec pays its own account, A's brokerage, by its performance
  // account. Written as the property; the verdict's figures (787,251.92 vs
  // 784,726.80) belong to a generated household that isn't committed.
  describe("engine/S1", () => {
    it("engine/S1 [ENG-22] the Retirement balance is the Retirement accounts' sum, and the Portfolio account takes the 2,428", async () => {
      const { db, appDb, cleanup } = await freshDb();
      try {
        const a = person(db, "Alex", "1975-06-15", true);
        const b = person(db, "Sam", "1977-06-15", false);
        seedJob(db, a, { annualSalary: "100000", startDate: "2010-01-01" });
        const jobB = seedJob(db, b, {
          annualSalary: "80000",
          startDate: "2010-01-01",
        });
        holding(db, {
          ownerPersonId: a,
          accountType: "401k",
          parentCategory: "Retirement",
          taxType: "preTax",
          amount: 300_000,
          label: "Alex 401k",
        });
        const portfolio = holding(db, {
          ownerPersonId: a,
          accountType: "brokerage",
          parentCategory: "Portfolio",
          taxType: "afterTax",
          amount: 50_000,
          label: "Alex brokerage",
        });
        const acct = seedContributionAccount(db, {
          personId: b,
          jobId: jobB,
          accountType: "brokerage",
          parentCategory: "Portfolio",
          taxTreatment: "after_tax",
          performanceAccountId: portfolio,
        });
        const contributionProfileId = fixedContributions(db, {
          [acct]: 2_428,
        });
        const years = await projectFromPayload(appDb, contributionProfileId);
        let worstGap = 0;
        for (const y of years) {
          const retirementAccounts = y.individualAccountBalances
            .filter((x) => x.parentCategory === "Retirement")
            .reduce((s, x) => s + x.balance, 0);
          worstGap = Math.max(
            worstGap,
            Math.abs(y.retirementBalance - retirementAccounts),
          );
        }
        const first = years.find((y) => y.year === 2026)!;
        const toPortfolio = first.individualAccountBalances
          .filter((x) => x.parentCategory === "Portfolio")
          .reduce((s, x) => s + x.contribution, 0);
        cents(
          { worstGap, toPortfolio },
          { worstGap: 0, toPortfolio: 2_428 },
          1,
        );
      } finally {
        cleanup();
      }
    });
  });
});

describe("answer key: a retirement year split by month (decision D3, J26)", () => {
  // Alex, born 1962-08-15, retires at 65: 2027. His 120,000 job ends
  // 2027-06-30, inside the retirement year (no raises, no inflation).
  // Budget 5,000 a month, a 401(k) of 1,000,000. D3 with J26 (a): the
  // retirement month is the last earner's job end date when it falls in
  // the retirement year, so 2027 runs January–June as work months (pay
  // 120,000 × 6/12 = 60,000) and July–December as retired months. Only
  // the work months' pay is pinned: how the split year's row reports its
  // retired half is the engine's (answer-key-behaviors' engine/D3-* cases).
  it("engine/D3 [ENG-05] a job ending 2027-06-30 pays 2027's six work months: 60,000", async () => {
    const { db, appDb, cleanup } = await freshDb();
    try {
      const { workPay, workMonths } = await midYearRetirementPay(db, appDb);
      cents({ workPay, workMonths }, { workPay: 60_000, workMonths: 6 });
    } finally {
      cleanup();
    }
  });

  // The same job paid every other Thursday from 2027-01-14, with a 401(k)
  // of 13,000 a year (500 a check): Jan 14, 28 … Jun 3, 17 are paid by
  // June 30, 12 of the schedule's 26 checks, so 2027's 401(k) entry is
  // 12/26 of its year, 13,000 × 12/26 = 6,000 in year-0 money.
  it("payload/D3-work-checks [ENG-05] biweekly checks to 2027-06-30: 12 of 26, 6,000 of the 401(k)", async () => {
    const { db, appDb, cleanup } = await freshDb();
    try {
      const { share, left } = await midYearRetirementPay(db, appDb, {
        biweekly401k: 13_000,
      });
      cents({ share, left }, { share: 12 / 26, left: 6_000 });
    } finally {
      cleanup();
    }
  });

  // The payload and the engine read the as-of year from the same day: a
  // snapshot dated Dec 31, 2026 makes 2027 a later year; one dated Jan 1,
  // 2027 makes it year 0, with all 12 months left (UD-01). Either way 2027
  // is split at the job's end, January–June: 60,000 of pay. In any zone.
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });
  it.each([
    ["America/Chicago", "2026-12-31", 6, 60_000],
    ["America/Chicago", "2027-01-01", 6, 60_000],
    ["Europe/Berlin", "2026-12-31", 6, 60_000],
    ["Europe/Berlin", "2027-01-01", 6, 60_000],
    ["Pacific/Auckland", "2026-12-31", 6, 60_000],
    ["Pacific/Auckland", "2027-01-01", 6, 60_000],
  ])(
    "payload/D3-year-key [ENG-05] %s, a snapshot dated %s: %i work months, 2027's work pay %i",
    async (tz, snapshotDate, months, pay) => {
      process.env.TZ = tz;
      const { db, appDb, cleanup } = await freshDb();
      try {
        const { workMonths, workPay } = await midYearRetirementPay(db, appDb, {
          snapshotDate,
        });
        cents({ workMonths, workPay }, { workMonths: months, workPay: pay });
      } finally {
        cleanup();
      }
    },
  );
});

/** engine/D3's household, run through the payload: 2027's pay, the work months the payload sends
 *  and, with a biweekly 401(k), its 2027 entry. */
async function midYearRetirementPay(
  db: SqliteDb,
  appDb: Db,
  opts: { snapshotDate?: string; biweekly401k?: number } = {},
) {
  const id = person(db, "Alex", "1962-08-15", true);
  db.update(sqliteSchema.retirementSettings)
    .set({ annualInflation: "0" })
    .where(eq(sqliteSchema.retirementSettings.personId, id))
    .run();
  db.update(sqliteSchema.retirementProfilePeople)
    .set({ salaryAnnualIncrease: "0" })
    .where(eq(sqliteSchema.retirementProfilePeople.personId, id))
    .run();
  if (opts.snapshotDate)
    db.insert(sqliteSchema.portfolioSnapshots)
      .values({ snapshotDate: opts.snapshotDate })
      .run();
  const jobId = seedJob(db, id, {
    annualSalary: "120000",
    startDate: "2010-01-01",
    endDate: "2027-06-30",
    ...(opts.biweekly401k && {
      payPeriod: "biweekly",
      anchorPayDate: "2027-01-14",
    }),
  });
  const contributionProfileId = opts.biweekly401k
    ? fixedContributions(db, {
        [seedContributionAccount(db, { personId: id, jobId })]:
          opts.biweekly401k,
      })
    : undefined;
  holding(db, {
    ownerPersonId: id,
    accountType: "401k",
    parentCategory: "Retirement",
    taxType: "preTax",
    amount: 1_000_000,
    label: "Alex 401k",
  });
  const budget = await seedBudgetProfile(db, "D3 budget");
  for (const p of db.select().from(sqliteSchema.budgetProfiles).all())
    if (p.id !== budget)
      db.update(sqliteSchema.budgetProfiles)
        .set({ isActive: false })
        .where(eq(sqliteSchema.budgetProfiles.id, p.id))
        .run();
  seedBudgetItem(db, budget, {
    category: "Essentials",
    subcategory: "Everything",
    amounts: [5_000],
  });
  const data = await fetchRetirementData(appDb, { contributionProfileId });
  const payload = (await buildEnginePayload(appDb, data, {
    asOf: new Date(),
  }))!;
  const input = payload.baseEngineInput;
  const y = calculateProjection({
    ...input,
    decumulationDefaults: buildDecumulationDefaults(
      payload.settings,
      { withdrawalTaxPreference: {} },
      payload.distributionTaxRates,
    ),
    accumulationOverrides: [],
    decumulationOverrides: [],
  }).projectionByYear.find((r) => r.year === 2027)!;
  const entry = input.contributionSpecs?.[0]?.partYear?.[2027];
  return {
    workPay: "workPay" in y ? (y.workPay?.total ?? 0) : 0,
    workMonths: input.retirementYearWorkMonths?.[id] ?? 0,
    share: entry?.share ?? Number.NaN,
    left: entry?.left ?? Number.NaN,
  };
}

describe("answer key: year 0's wages of a job that ended before the plan (Y0W)", () => {
  // Alex's job at 120,000 a year (2010-01-01 to 2026-02-28) ended before
  // the snapshot's April 1. Its pay is the checks it paid through its last
  // day (Q-ENDED-PAY-MEASURE): biweekly from its start, 2010-01-01 (no anchor
  // payday). 2010-01-01 to 2026-01-01 is 5,844 days = 417 × 14 + 6, so 2026's
  // paydays are Jan 9, Jan 23, Feb 6, Feb 20 (Mar 6 is past its end): 4
  // checks, 120,000 × 4/26 = 18,461.54. With a job from March 1 that the
  // projection follows, that job's months before the plan count at its pay,
  // so none is sent.
  type OtherPay = { name: string; isCash: boolean; federalTaxable: boolean };
  // Other pay on each of the job's checks: its rows, with their amounts in the entry.
  function withOtherPay(
    db: BetterSQLite3Database<typeof sqliteSchema>,
    jobId: number,
    lines: readonly (OtherPay & { amount: number })[],
  ) {
    const amounts = Object.fromEntries(
      lines.map(({ name, isCash, federalTaxable, amount }) => {
        const row = db
          .insert(sqliteSchema.paycheckEarnings)
          .values({ jobId, earningName: name, isCash, federalTaxable })
          .returning({ id: sqliteSchema.paycheckEarnings.id })
          .get();
        return [String(row.id), amount];
      }),
    );
    const [profile] = db.select().from(sqliteSchema.salaryProfiles).all();
    const salaries = { ...profile!.salaries };
    salaries[String(jobId)] = {
      ...salaries[String(jobId)]!,
      otherEarnings: amounts,
    };
    db.update(sqliteSchema.salaryProfiles).set({ salaries }).run();
  }

  async function wagesBefore(
    nextJob: boolean,
    salaryEntry = true,
    unreadableEntry = false,
    bonus: {
      bonusMonth: number | null;
      bonusDayOfMonth: number | null;
    } | null = null,
    otherPay: Parameters<typeof withOtherPay>[2] = [],
    payroll: { preTax401k: number; noWithholdingTable?: boolean } | null = null,
  ) {
    const { db, appDb, cleanup } = await freshDb();
    let contributionProfileId: number | undefined;
    try {
      const id = person(db, "Alex", "1958-08-15", true);
      db.insert(sqliteSchema.portfolioSnapshots)
        .values({ snapshotDate: "2026-04-01" })
        .run();
      holding(db, {
        ownerPersonId: id,
        accountType: "401k",
        parentCategory: "Retirement",
        taxType: "preTax",
        amount: 500_000,
        label: "Alex 401k",
      });
      const ended = {
        startDate: "2010-01-01",
        endDate: "2026-02-28",
      };
      if (salaryEntry) {
        const jobId = seedJob(db, id, {
          annualSalary: "120000",
          ...ended,
          ...(bonus && { bonusPercent: "0.10", ...bonus }),
          ...(payroll?.noWithholdingTable && { w4Box2cChecked: true }),
        });
        if (otherPay.length > 0) withOtherPay(db, jobId, otherPay);
        if (payroll) {
          const acct = seedContributionAccount(db, { personId: id, jobId });
          contributionProfileId = fixedContributions(db, {
            [acct]: payroll.preTax401k,
          });
          // Its W-4 (MFJ, step 2(c) checked) has no withholding table.
          if (payroll.noWithholdingTable)
            db.delete(sqliteSchema.taxBrackets)
              .where(
                and(
                  eq(sqliteSchema.taxBrackets.filingStatus, "MFJ"),
                  eq(sqliteSchema.taxBrackets.w4Checkbox, true),
                ),
              )
              .run();
        }
      } else {
        const job = db
          .insert(sqliteSchema.jobs)
          .values({ personId: id, employerName: "OldCo", ...ended })
          .returning({ id: sqliteSchema.jobs.id })
          .get();
        if (unreadableEntry) {
          const profileId = seedSalaryProfile(db, {
            name: "Odd entry",
            // eslint-disable-next-line no-restricted-syntax -- a stored entry of another shape, as the column can hold it
            salaries: { [String(job.id)]: 7 as unknown as SalaryEntry },
          });
          db.delete(sqliteSchema.appSettings)
            .where(
              eq(sqliteSchema.appSettings.key, SK_ACTIVE_SALARY_PROFILE_ID),
            )
            .run();
          seedAppSetting(db, SK_ACTIVE_SALARY_PROFILE_ID, profileId);
        }
      }
      if (nextJob)
        seedJob(db, id, { annualSalary: "90000", startDate: "2026-03-01" });
      const data = await fetchRetirementData(appDb, { contributionProfileId });
      const payload = (await buildEnginePayload(appDb, data, {
        asOf: new Date(),
      }))!;
      const input = payload.baseEngineInput;
      const notes = input.inputWarnings ?? [];
      return { id, sent: input.firstYearWagesBefore, notes };
    } finally {
      cleanup();
    }
  }

  it("payload/Y0W-ended-job [ENG-05] a job ended February 28 at 120,000: its 4 checks, 18,461.54 before the plan", async () => {
    const { id, sent } = await wagesBefore(false);
    cents(sent?.[id] ?? Number.NaN, 18_461.54);
  });

  // A 10% bonus (120,000 × 10% = 12,000) dated February 15 is paid on the
  // first payday on or after it, Feb 20, the job's 4th check, before its last
  // day: 18,461.54 + 12,000 = 30,461.54.
  it("payload/ENDED-PAY-bonus [ENG-05] its bonus dated February 15 is paid before its end: 30,461.54", async () => {
    const { id, sent } = await wagesBefore(false, true, false, {
      bonusMonth: 2,
      bonusDayOfMonth: 15,
    });
    cents(sent?.[id] ?? Number.NaN, 30_461.54);
  });

  // Its federally taxable other pay, as Paycheck's federal wages count it:
  // 200 shift pay (cash) and 50 group life (imputed) on each of its 4 checks,
  // 4 × 250 = 1,000. 18,461.54 + 1,000 = 19,461.54.
  it("payload/ENDED-OTHER-PAY [ENG-05] its taxable other pay on each check counts, cash or imputed: 19,461.54", async () => {
    const { id, sent } = await wagesBefore(false, true, false, null, [
      { name: "Shift pay", isCash: true, federalTaxable: true, amount: 200 },
      { name: "Group life", isCash: false, federalTaxable: true, amount: 50 },
    ]);
    cents(sent?.[id] ?? Number.NaN, 19_461.54);
  });

  // 100 a check paid in cash but not federally taxable isn't wages: 18,461.54.
  it("payload/ENDED-OTHER-PAY-untaxed [ENG-05] other pay that isn't federally taxable is left out: 18,461.54", async () => {
    const { id, sent } = await wagesBefore(false, true, false, null, [
      { name: "Per diem", isCash: true, federalTaxable: false, amount: 100 },
    ]);
    cents(sent?.[id] ?? Number.NaN, 18_461.54);
  });

  // Dated March 15, after its last day: not its pay. 18,461.54.
  it("payload/ENDED-PAY-bonus-after-end [ENG-05] its bonus dated March 15, after its end, is left out: 18,461.54", async () => {
    const { id, sent } = await wagesBefore(false, true, false, {
      bonusMonth: 3,
      bonusDayOfMonth: 15,
    });
    cents(sent?.[id] ?? Number.NaN, 18_461.54);
  });

  it("payload/Y0W-job-change [ENG-05] a job change (the next job current from March 1): none sent", async () => {
    const { sent } = await wagesBefore(true);
    if (sent !== undefined) throw new Error(`sent ${JSON.stringify(sent)}`);
  });

  // The ended job has no Salary Profile entry: its wages count as $0 only
  // with a note that names the job (RULES review rule 4). None is sent.
  it("payload/Y0W-no-salary [ENG-05] an ended job with no Salary Profile entry: none sent, the job named", async () => {
    const { sent, notes } = await wagesBefore(false, false);
    if (sent !== undefined) throw new Error(`sent ${JSON.stringify(sent)}`);
    expect(notes.filter((n) => n.includes("OldCo"))).toEqual([
      "The job at OldCo (ended 2026-02-28) has no salary in the active Salary Profile, so the Projection counts its pay this year as $0. Add its salary on the Paycheck page.",
    ]);
  });

  // Its 12,000 bonus has no month: it may be paid after its last day, so it isn't counted
  // (18,461.54), and a note names the job (RULES review rule 4).
  it("payload/ENDED-PAY-undated-bonus [ENG-05] its bonus with no month is left out, the job named", async () => {
    const { id, sent, notes } = await wagesBefore(false, true, false, {
      bonusMonth: null,
      bonusDayOfMonth: null,
    });
    cents(sent?.[id] ?? Number.NaN, 18_461.54);
    expect(notes.filter((n) => n.includes("TestCo"))).toEqual([
      "The bonus from TestCo (ended 2026-02-28) has no month in the active Salary Profile, so the Projection doesn't count it in this year's pay. Give it a month on the Paycheck page to count it.",
    ]);
  });

  // Its checks paid a pre-tax 401(k) of 6,500 a year (250 a check): Paycheck's federal wages
  // take its 4 checks' 1,000 off, 18,461.54 − 1,000 = 17,461.54.
  it("payload/ENDED-PRETAX [ENG-05] its checks' pre-tax 401(k) money is taken off: 17,461.54", async () => {
    const { id, sent, notes } = await wagesBefore(
      false,
      true,
      false,
      null,
      [],
      { preTax401k: 6_500 },
    );
    cents(sent?.[id] ?? Number.NaN, 17_461.54);
    expect(notes.filter((n) => n.includes("TestCo"))).toEqual([]);
  });

  // With no withholding table for its W-4, Paycheck can't price the job: its pay before
  // pre-tax money counts (18,461.54), and a note names the job.
  it("payload/ENDED-PRETAX-no-tables [ENG-05] a job Paycheck can't price counts its pay before pre-tax money, the job named", async () => {
    const { id, sent, notes } = await wagesBefore(
      false,
      true,
      false,
      null,
      [],
      { preTax401k: 6_500, noWithholdingTable: true },
    );
    cents(sent?.[id] ?? Number.NaN, 18_461.54);
    expect(notes.filter((n) => n.includes("TestCo"))).toEqual([
      "The job at TestCo (ended 2026-02-28) has no withholding table (Tax Brackets) for its W-4 status and step 2(c) box, so the Projection counts its pay this year before its pre-tax money. Add the table in Settings → Reference Data.",
    ]);
  });

  // A job held now with no Salary Profile entry: its pay counts as $0 with a note that names it.
  it("payload/no-salary-now [ENG-05] a job held now with no Salary Profile entry: the job named", async () => {
    const { db, appDb, cleanup } = await freshDb();
    try {
      const id = person(db, "Alex", "1980-08-15", true);
      holding(db, {
        ownerPersonId: id,
        accountType: "401k",
        parentCategory: "Retirement",
        taxType: "preTax",
        amount: 500_000,
        label: "Alex 401k",
      });
      db.insert(sqliteSchema.jobs)
        .values({
          personId: id,
          employerName: "NowCo",
          startDate: "2020-01-01",
        })
        .run();
      const data = await fetchRetirementData(appDb, {});
      const payload = (await buildEnginePayload(appDb, data, {
        asOf: new Date(),
      }))!;
      const notes = payload.baseEngineInput.inputWarnings ?? [];
      expect(notes.filter((n) => n.includes("NowCo"))).toEqual([
        "The job at NowCo has no salary in the active Salary Profile, so the Projection counts its pay as $0. Add its salary on the Paycheck page.",
      ]);
    } finally {
      cleanup();
    }
  });

  /** The engine input for Alex holding a job now (biweekly, 26 checks a year) with `otherPay`. */
  async function followedOtherPay(
    annualSalary: string,
    otherPay: Parameters<typeof withOtherPay>[2],
  ) {
    const { db, appDb, cleanup } = await freshDb();
    try {
      const id = person(db, "Alex", "1980-08-15", true);
      holding(db, {
        ownerPersonId: id,
        accountType: "401k",
        parentCategory: "Retirement",
        taxType: "preTax",
        amount: 500_000,
        label: "Alex 401k",
      });
      const jobId = seedJob(db, id, { annualSalary, startDate: "2020-01-01" });
      withOtherPay(db, jobId, otherPay);
      const data = await fetchRetirementData(appDb, {});
      const payload = (await buildEnginePayload(appDb, data, {
        asOf: new Date(),
      }))!;
      const input = payload.baseEngineInput;
      return { id, input, notes: input.inputWarnings ?? [] };
    } finally {
      cleanup();
    }
  }

  // 200 shift pay (cash) and 50 group life (imputed), both federally taxable, on each of 26
  // checks: 26 × 250 = 6,500. 100 a check of per diem isn't federally taxable: left out.
  it("payload/FOLLOWED-OTHER-PAY [ENG-05] a followed job's taxable other pay, a full year of checks: 6,500", async () => {
    const { id, input } = await followedOtherPay("100000", [
      { name: "Shift pay", isCash: true, federalTaxable: true, amount: 200 },
      { name: "Group life", isCash: false, federalTaxable: true, amount: 50 },
      { name: "Per diem", isCash: true, federalTaxable: false, amount: 100 },
    ]);
    expect(input.otherWagesByPerson).toEqual({ [id]: 6_500 });
    expect(input.currentSalary).toBe(100_000);
  });

  // A job with other pay and no salary: other pay is held as a share of salary, so it counts
  // none, and a note names the job (RULES review rule 4).
  it("payload/FOLLOWED-OTHER-PAY-no-salary [ENG-05] other pay on a job with no salary: none sent, the job named", async () => {
    const { input, notes } = await followedOtherPay("0", [
      { name: "Shift pay", isCash: true, federalTaxable: true, amount: 200 },
    ]);
    expect(input.otherWagesByPerson).toBeUndefined();
    expect(notes.filter((n) => n.includes("other pay"))).toEqual([
      "The job at TestCo has other pay but no salary in the active Salary Profile, so the Projection doesn't count its other pay. Add its salary on the Paycheck page.",
    ]);
  });

  // The entry is stored but this version can't read it: one note, the unreadable one, names the
  // job; the no-salary note's advice (add it) would contradict it (update Ledgr).
  it("payload/Y0W-unreadable-salary [ENG-05] an ended job whose entry can't be read: one note names it", async () => {
    const { sent, notes } = await wagesBefore(false, false, true);
    if (sent !== undefined) throw new Error(`sent ${JSON.stringify(sent)}`);
    expect(notes.filter((n) => n.includes("OldCo"))).toEqual([
      `The saved salary for OldCo in Salary Profile "Odd entry" can't be read by this version of Ledgr, so that job has none there. Update Ledgr, or enter it again.`,
    ]);
  });
});

describe("answer key: the plan's as-of date is the snapshot's calendar day", () => {
  // A snapshot dated 2026-01-01 is that day where the household lives, in
  // any time zone (RULES § Time Resolution): year 0 is 2026. Read as UTC
  // midnight, it is the evening of Dec 31 in US zones. A job starting that
  // day, paid monthly on the 1st, has paid its Jan 1 check (a check dated on
  // or before the as-of day is paid): 11 of 12 left, 6,000 × 11/12 = 5,500.
  const zone = process.env.TZ;
  afterEach(() => {
    process.env.TZ = zone;
  });
  it.each(["America/Chicago", "Europe/Berlin", "Pacific/Auckland"])(
    "payload/F3-new-year-snapshot [ENG-05] a snapshot dated Jan 1 makes year 0 2026 (%s)",
    async (tz) => {
      process.env.TZ = tz;
      const { db, appDb, cleanup } = await freshDb();
      try {
        const id = person(db, "Alex", "1980-08-15", true);
        holding(db, {
          ownerPersonId: id,
          accountType: "401k",
          parentCategory: "Retirement",
          taxType: "preTax",
          amount: 500_000,
          label: "Alex 401k",
        });
        const jobId = seedJob(db, id, {
          annualSalary: "60000",
          startDate: "2026-01-01",
          payPeriod: "monthly",
          anchorPayDate: "2026-01-01",
        });
        const account = seedContributionAccount(db, { personId: id, jobId });
        const contributionProfileId = fixedContributions(db, {
          [account]: 6_000,
        });
        const data = await fetchRetirementData(appDb, {
          contributionProfileId,
        });
        const payload = (await buildEnginePayload(appDb, data, {
          asOf: new Date(),
        }))!;
        const input = payload.baseEngineInput;
        cents(
          {
            asOfYear: input.asOfDate.getFullYear(),
            asOfMonth: input.asOfDate.getMonth() + 1,
            asOfDay: input.asOfDate.getDate(),
            left:
              input.contributionSpecs?.[0]?.partYear?.[2026]?.left ??
              Number.NaN,
          },
          { asOfYear: 2026, asOfMonth: 1, asOfDay: 1, left: 5_500 },
        );
      } finally {
        cleanup();
      }
    },
  );
});

describe("answer key: LM3Y, year 0 by the job's checks, through the payload", () => {
  // Alex's job pays every other Friday from its 2010-01-01 anchor (Jan 9,
  // 23, Feb 6, 20, Mar 6, … in 2026: 26 checks), with a 6,000-a-year 401(k).
  // The clock is Mar 7. The plan's as-of day is the snapshot's when there
  // is one, else the clock's (a check dated on or before it is paid).
  const MAR_7 = new Date(2026, 2, 7);

  /** The payload's year-0 401(k) spec and its year-0 employee money. */
  async function yearZeroOf(snapshotDate: string | null) {
    vi.setSystemTime(new Date(2026, 2, 7, 12));
    const { db, appDb, cleanup } = await freshDb();
    try {
      const id = person(db, "Alex", "1980-08-15", true);
      if (snapshotDate) {
        db.insert(sqliteSchema.portfolioSnapshots)
          .values({ snapshotDate })
          .run();
        holding(db, {
          ownerPersonId: id,
          accountType: "401k",
          parentCategory: "Retirement",
          taxType: "preTax",
          amount: 100_000,
          label: "Alex 401k",
        });
      }
      const jobId = seedJob(db, id, {
        annualSalary: "120000",
        startDate: "2010-01-01",
        payPeriod: "biweekly",
        anchorPayDate: "2010-01-01",
      });
      const account = seedContributionAccount(db, { personId: id, jobId });
      const contributionProfileId = fixedContributions(db, {
        [account]: 6_000,
      });
      const data = await fetchRetirementData(appDb, { contributionProfileId });
      const payload = (await buildEnginePayload(appDb, data, {
        asOf: MAR_7,
      }))!;
      const spec = payload.baseEngineInput.contributionSpecs?.[0];
      const y = calculateProjection({
        ...payload.baseEngineInput,
        decumulationDefaults: buildDecumulationDefaults(
          payload.settings,
          { withdrawalTaxPreference: {} },
          payload.distributionTaxRates,
        ),
        accumulationOverrides: [],
        decumulationOverrides: [],
      }).projectionByYear.find((r) => r.year === 2026)!;
      return {
        share: spec?.partYear?.[2026]?.share ?? Number.NaN,
        left: spec?.partYear?.[2026]?.left ?? Number.NaN,
        employee: "totalEmployee" in y ? y.totalEmployee : Number.NaN,
      };
    } finally {
      cleanup();
    }
  }

  it("payload/LM3Y-snapshot-as-of [ENG-05] a snapshot dated Mar 1 with the clock at Mar 7: 4 checks paid, 22/26", async () => {
    // Jan 9, 23, Feb 6, 20 are paid by Mar 1; Mar 6 is after it.
    const { share } = await yearZeroOf("2026-03-01");
    cents(share, 22 / 26);
  });

  it("payload/LM3Y-clock-as-of [ENG-05] no snapshot: the clock's Mar 7, Mar 6 paid, 21/26", async () => {
    const { share } = await yearZeroOf(null);
    cents(share, 21 / 26);
  });

  it("payload/LM3Y-engine-left [ENG-05] the engine's year-0 401(k) money is the cap pass's left: 6,000 × 22/26 = 5,076.92", async () => {
    const { left, employee } = await yearZeroOf("2026-03-01");
    cents({ left, employee }, { left: 5076.92, employee: 5076.92 });
  });
});

describe("answer key: LM3Y, a job ending in year 0 puts in its checks left", () => {
  // Alex's 120,000 job pays every other Friday from Jan 9, 2026 and ends
  // 2026-06-30: Jan 9, 23, Feb 6, 20, Mar 6, 20, Apr 3, 17, May 1, 15, 29,
  // Jun 12, 26 are its 13 checks of the schedule's 26. The clock is Apr 8
  // (no snapshot): 7 are paid, 6 are left. Each check puts 500 in the 401(k)
  // (13,000 a year), matched at 50% (250), and 200 in a Retirement
  // brokerage, which has no IRS limit. Year 0 puts in what the 6 checks left
  // carry: 401(k) 6 × 500 = 3,000, match 6 × 250 = 1,500, brokerage
  // 6 × 200 = 1,200. A share of 6/13 of the year's rate (26 checks) would
  // double the brokerage and the match: 2,400 and 3,000.
  // Born 1980 the job's end is a gap in a working year 0; born 1961 Alex
  // retires at 65 in 2026, so year 0 is the retirement year, split at the
  // job's end (Apr–Jun, 3 work months).
  async function yearZeroOf(dateOfBirth: string) {
    vi.setSystemTime(new Date(2026, 3, 8, 12));
    const { db, appDb, cleanup } = await freshDb();
    try {
      const id = person(db, "Alex", dateOfBirth, true);
      const jobId = seedJob(db, id, {
        annualSalary: "120000",
        startDate: "2010-01-01",
        endDate: "2026-06-30",
        payPeriod: "biweekly",
        anchorPayDate: "2026-01-09",
      });
      const k401 = seedContributionAccount(db, {
        personId: id,
        jobId,
        employerMatchType: "percent_of_contribution",
        employerMatchValue: "50",
        employerMatchRate: "0.5",
        employerMaxMatchPct: "0",
      });
      const brokerage = seedContributionAccount(db, {
        personId: id,
        jobId,
        accountType: "brokerage",
        taxTreatment: "after_tax",
      });
      const contributionProfileId = seedContributionProfile(db, {
        name: "Answer key",
        contributionActiveFields: {
          contributionAccounts: {
            [k401]: {
              contributionValue: "500",
              contributionMethod: "fixed_per_period",
            },
            [brokerage]: {
              contributionValue: "200",
              contributionMethod: "fixed_per_period",
            },
          },
        },
      });
      const data = await fetchRetirementData(appDb, { contributionProfileId });
      const payload = (await buildEnginePayload(appDb, data, {
        asOf: new Date(),
      }))!;
      const y = calculateProjection({
        ...payload.baseEngineInput,
        decumulationDefaults: buildDecumulationDefaults(
          payload.settings,
          { withdrawalTaxPreference: {} },
          payload.distributionTaxRates,
        ),
        accumulationOverrides: [],
        decumulationOverrides: [],
      }).projectionByYear.find((r) => r.year === 2026)!;
      return y;
    } finally {
      cleanup();
    }
  }

  it("payload/LM3Y-job-ends-working [ENG-05] a working year 0: 401(k) 3,000, match 1,500, brokerage 1,200", async () => {
    const y = await yearZeroOf("1980-08-15");
    if (y.phase !== "accumulation") throw new Error("year 0 is working");
    const employee = (category: string) =>
      y.slots.find((s) => s.category === category)?.employeeContrib ??
      Number.NaN;
    cents(
      {
        k401: employee("401k"),
        brokerage: employee("brokerage"),
        employer: y.totalEmployer,
      },
      { k401: 3_000, brokerage: 1_200, employer: 1_500 },
    );
  });

  it("payload/LM3Y-job-ends-split [ENG-05] a split year 0: 3,000 + 1,200 put in, 1,500 matched", async () => {
    const y = await yearZeroOf("1961-08-15");
    if (y.phase !== "decumulation") throw new Error("year 0 is retired");
    cents(y.workContributions ?? { employee: 0, employer: 0 }, {
      employee: 4_200,
      employer: 1_500,
    });
  });
});
