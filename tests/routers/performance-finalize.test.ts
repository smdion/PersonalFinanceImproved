/** finalizeYear end to end (async transactions run on SQLite through
 *  withAsyncTransactions). */
import "./setup-mocks";
import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import * as schema from "@/lib/db/schema-sqlite";
import { PERF_CATEGORY_DISPLAY_ORDER } from "@/lib/config/display-labels";
import type { SalaryEntry } from "@/lib/db/shapes/salary-entry-defaults";
import { SK_ACTIVE_SALARY_PROFILE_ID } from "@/lib/constants/settings-keys";
import {
  adminSession,
  createTestCallerFor,
  seedAppSetting,
  seedJob,
  seedPerformanceAccount,
  seedPerson,
  seedSalaryProfile,
  TEST_NOW,
} from "./setup";
import { performanceRouter } from "@/server/routers/performance";

const createTestCaller = createTestCallerFor({
  performance: performanceRouter,
});

/** A 2024 account row to finalize, with `service` active, a mapped cash account and card,
 *  and (when `fetched`) an accounts list holding only another account. */
function refusedFinalize(
  db: Awaited<ReturnType<typeof createTestCaller>>["db"],
  service: "ynab" | "actual",
  fetched: boolean,
) {
  seedAppSetting(db, "active_budget_api", service);
  const mapped = (localId: string, remoteAccountId: string) => ({
    localId,
    localName: localId,
    remoteAccountId,
    syncDirection: "pull" as const,
  });
  db.insert(schema.apiConnections)
    .values({
      service,
      config: { serverUrl: "http://budget.example" },
      accountMappings: [
        mapped("creditCard", "acct-card-gone"),
        ...(fetched ? [mapped("cash", "acct-cash-gone")] : []),
      ],
    })
    .run();
  if (fetched)
    db.insert(schema.budgetApiCache)
      .values({
        service,
        cacheKey: "accounts",
        data: [{ id: "acct-other", name: "Other", balance: 100 }],
      })
      .run();
  db.insert(schema.accountPerformance)
    .values({
      year: 2024,
      performanceAccountId: seedPerformanceAccount(db),
      institution: "Fidelity",
      accountLabel: "401k",
      beginningBalance: "1000",
      totalContributions: "0",
      yearlyGainLoss: "0",
      endingBalance: "1000",
      employerContributions: "0",
      fees: "0",
      distributions: "0",
      isActive: true,
      parentCategory: "Retirement",
    })
    .run();
}

describe("performance.finalizeYear", () => {
  it("writes a category's year that had no annual row, and can't run twice", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const perfId = seedPerformanceAccount(db);
      db.insert(schema.accountPerformance)
        .values({
          year: 2024,
          performanceAccountId: perfId,
          institution: "Fidelity",
          accountLabel: "401k",
          beginningBalance: "1000",
          totalContributions: "500",
          yearlyGainLoss: "100",
          endingBalance: "1600",
          employerContributions: "0",
          fees: "0",
          distributions: "0",
          isActive: true,
          parentCategory: "Retirement",
        })
        .run();
      await caller.performance.finalizeYear({ year: 2024 });
      const rows = db
        .select()
        .from(schema.annualPerformance)
        .where(eq(schema.annualPerformance.year, 2024))
        .all();
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.isFinalized)).toBe(true);
      const portfolio = rows.find((r) => r.category === "Portfolio");
      expect(Number(portfolio?.endingBalance)).toBe(1600);
      await expect(
        caller.performance.finalizeYear({ year: 2024 }),
      ).rejects.toThrow(/already finalized/);
    } finally {
      cleanup();
    }
  });

  it("stores Portfolio as the account categories' sum, Retirement rollup aside, and refuses a sent rollup", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const add = (accountType: string, end: string) => {
        const id = seedPerformanceAccount(db, {
          institution: `Example ${accountType}`,
          accountType,
          accountLabel: accountType,
          parentCategory:
            accountType === "brokerage" ? "Portfolio" : "Retirement",
        });
        db.insert(schema.accountPerformance)
          .values({
            year: 2024,
            performanceAccountId: id,
            institution: `Example ${accountType}`,
            accountLabel: accountType,
            beginningBalance: end,
            totalContributions: "0",
            yearlyGainLoss: "0",
            endingBalance: end,
            employerContributions: "0",
            fees: "0",
            distributions: "0",
            isActive: true,
            parentCategory:
              accountType === "brokerage" ? "Portfolio" : "Retirement",
          })
          .run();
      };
      add("401k", "100000");
      add("hsa", "20000");
      add("brokerage", "50000");
      // The page's modal rows: the year's account-type categories, sent back as they are.
      const summary = await caller.performance.computeSummary();
      const sent = summary.annualRows
        .filter(
          (r) =>
            r.year === 2024 &&
            r.category !== "Portfolio" &&
            r.category !== "Retirement",
        )
        .map((r) => ({
          category: PERF_CATEGORY_DISPLAY_ORDER.find((c) => c === r.category)!,
          beginningBalance: String(r.beginningBalance),
          totalContributions: String(r.totalContributions),
          yearlyGainLoss: String(r.yearlyGainLoss),
          endingBalance: String(r.endingBalance),
          employerContributions: String(r.employerContributions),
          distributions: String(r.distributions),
          fees: String(r.fees),
          rollovers: String(r.rollovers),
          lifetimeGains: String(r.lifetimeGains),
          lifetimeContributions: String(r.lifetimeContributions),
          lifetimeMatch: String(r.lifetimeMatch),
        }));
      for (const category of ["Portfolio", "Retirement"] as const)
        await expect(
          caller.performance.finalizeYear({
            year: 2024,
            overrides: [...sent, { ...sent[0]!, category }],
          }),
        ).rejects.toThrow(/adds up the account categories/);
      await caller.performance.finalizeYear({ year: 2024, overrides: sent });
      const portfolio = db
        .select()
        .from(schema.annualPerformance)
        .where(eq(schema.annualPerformance.year, 2024))
        .all()
        .find((r) => r.category === "Portfolio");
      expect(Number(portfolio?.endingBalance)).toBe(170000);
    } finally {
      cleanup();
    }
  });

  it("stores a category's reviewed figures as sent, its lifetime included", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      db.insert(schema.accountPerformance)
        .values({
          year: 2024,
          performanceAccountId: seedPerformanceAccount(db),
          institution: "Fidelity",
          accountLabel: "401k",
          beginningBalance: "1000",
          totalContributions: "0",
          yearlyGainLoss: "100",
          endingBalance: "1100",
          employerContributions: "0",
          fees: "0",
          distributions: "0",
          isActive: true,
          parentCategory: "Retirement",
        })
        .run();
      await caller.performance.finalizeYear({
        year: 2024,
        overrides: [
          {
            category: "401k/IRA",
            beginningBalance: "1000",
            totalContributions: "0",
            yearlyGainLoss: "100",
            endingBalance: "1100",
            employerContributions: "0",
            distributions: "0",
            fees: "0",
            rollovers: "0",
            lifetimeGains: "7777.77",
            lifetimeContributions: "5000",
            lifetimeMatch: "250",
          },
        ],
      });
      const row = db
        .select()
        .from(schema.annualPerformance)
        .where(eq(schema.annualPerformance.year, 2024))
        .all()
        .find((r) => r.category === "401k/IRA");
      expect(
        [
          row?.lifetimeGains,
          row?.lifetimeContributions,
          row?.lifetimeMatch,
        ].map(Number),
      ).toEqual([7777.77, 5000, 250]);
    } finally {
      cleanup();
    }
  });

  it("carries lifetime across a gap year, and refuses reviewed figures for a category the year doesn't have", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      // 2022 is the last year on file before 2024; 2023 has no rows.
      for (const category of ["401k/IRA", "Portfolio"])
        db.insert(schema.annualPerformance)
          .values({
            year: 2022,
            category,
            beginningBalance: "0",
            totalContributions: "0",
            yearlyGainLoss: "0",
            endingBalance: "1000",
            lifetimeGains: "1000",
            lifetimeContributions: "0",
            lifetimeMatch: "0",
            isFinalized: true,
          })
          .run();
      db.insert(schema.accountPerformance)
        .values({
          year: 2024,
          performanceAccountId: seedPerformanceAccount(db),
          institution: "Fidelity",
          accountLabel: "401k",
          beginningBalance: "1000",
          totalContributions: "0",
          yearlyGainLoss: "100",
          endingBalance: "1100",
          employerContributions: "0",
          fees: "0",
          distributions: "0",
          isActive: true,
          parentCategory: "Retirement",
        })
        .run();
      const brokerage = {
        category: "Brokerage" as const,
        beginningBalance: "0",
        totalContributions: "0",
        yearlyGainLoss: "0",
        endingBalance: "500",
        employerContributions: "0",
        distributions: "0",
        fees: "0",
        rollovers: "0",
        lifetimeGains: "0",
        lifetimeContributions: "0",
        lifetimeMatch: "0",
      };
      await expect(
        caller.performance.finalizeYear({ year: 2024, overrides: [brokerage] }),
      ).rejects.toThrow(/no Brokerage row and no Brokerage accounts/);
      await caller.performance.finalizeYear({ year: 2024 });
      const rows = db
        .select()
        .from(schema.annualPerformance)
        .where(eq(schema.annualPerformance.year, 2024))
        .all();
      for (const category of ["401k/IRA", "Portfolio"])
        expect(
          Number(rows.find((r) => r.category === category)?.lifetimeGains),
        ).toBe(1100);
    } finally {
      cleanup();
    }
  });

  // No earlier Portfolio row (a demo-shaped seed), or a doubled one: Portfolio
  // adds its categories either way, and the earlier row stays as stored.
  for (const earlierPortfolio of [undefined, "2000"])
    it(`builds Portfolio's lifetime from its categories (earlier Portfolio ${earlierPortfolio ?? "none"})`, async () => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        const lifetimes = earlierPortfolio
          ? { "401k/IRA": "1000", Portfolio: earlierPortfolio }
          : { "401k/IRA": "1000" };
        for (const [category, lifetimeGains] of Object.entries(lifetimes))
          db.insert(schema.annualPerformance)
            .values({
              year: 2023,
              category,
              beginningBalance: "0",
              totalContributions: "0",
              yearlyGainLoss: "0",
              endingBalance: "1000",
              lifetimeGains,
              lifetimeContributions: "0",
              lifetimeMatch: "0",
              isFinalized: true,
            })
            .run();
        db.insert(schema.accountPerformance)
          .values({
            year: 2024,
            performanceAccountId: seedPerformanceAccount(db),
            institution: "Fidelity",
            accountLabel: "401k",
            beginningBalance: "1000",
            totalContributions: "0",
            yearlyGainLoss: "100",
            endingBalance: "1100",
            employerContributions: "0",
            fees: "0",
            distributions: "0",
            isActive: true,
            parentCategory: "Retirement",
          })
          .run();
        await caller.performance.finalizeYear({ year: 2024 });
        const portfolio = (year: number) =>
          db
            .select()
            .from(schema.annualPerformance)
            .where(eq(schema.annualPerformance.year, year))
            .all()
            .find((r) => r.category === "Portfolio");
        expect(Number(portfolio(2024)?.lifetimeGains)).toBe(1100);
        if (earlierPortfolio)
          expect(Number(portfolio(2023)?.lifetimeGains)).toBe(2000);
      } finally {
        cleanup();
      }
    });

  it("stores the reviewed figures for a category row with no account rows, and adds them to Portfolio", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      db.insert(schema.annualPerformance)
        .values({
          year: 2024,
          category: "HSA",
          beginningBalance: "20000",
          totalContributions: "0",
          yearlyGainLoss: "0",
          endingBalance: "20000",
          lifetimeGains: "0",
          lifetimeContributions: "0",
          lifetimeMatch: "0",
          isFinalized: false,
        })
        .run();
      db.insert(schema.accountPerformance)
        .values({
          year: 2024,
          performanceAccountId: seedPerformanceAccount(db),
          institution: "Fidelity",
          accountLabel: "401k",
          beginningBalance: "1000",
          totalContributions: "0",
          yearlyGainLoss: "0",
          endingBalance: "1000",
          employerContributions: "0",
          fees: "0",
          distributions: "0",
          isActive: true,
          parentCategory: "Retirement",
        })
        .run();
      await caller.performance.finalizeYear({
        year: 2024,
        overrides: [
          {
            category: "HSA",
            beginningBalance: "20000",
            totalContributions: "0",
            yearlyGainLoss: "500",
            endingBalance: "20500",
            employerContributions: "0",
            distributions: "0",
            fees: "0",
            rollovers: "0",
            lifetimeGains: "500",
            lifetimeContributions: "0",
            lifetimeMatch: "0",
          },
        ],
      });
      const rows = db
        .select()
        .from(schema.annualPerformance)
        .where(eq(schema.annualPerformance.year, 2024))
        .all();
      const hsa = rows.find((r) => r.category === "HSA");
      expect(hsa?.isFinalized).toBe(true);
      expect(Number(hsa?.endingBalance)).toBe(20500);
      expect(Number(hsa?.lifetimeGains)).toBe(500);
      const portfolio = rows.find((r) => r.category === "Portfolio");
      expect(Number(portfolio?.endingBalance)).toBe(21500);
    } finally {
      cleanup();
    }
  });

  it("adds and finalizes a category row with no account rows, and carries a closed category's lifetime", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const annual = (
        year: number,
        category: string,
        end: string,
        lifetimeGains: string,
        isFinalized: boolean,
      ) =>
        db
          .insert(schema.annualPerformance)
          .values({
            year,
            category,
            beginningBalance: end,
            totalContributions: "0",
            yearlyGainLoss: "0",
            endingBalance: end,
            lifetimeGains,
            lifetimeContributions: "0",
            lifetimeMatch: "0",
            isFinalized,
          })
          .run();
      // 2023: a brokerage, since closed, holds lifetime gains of its own.
      annual(2023, "Brokerage", "0", "3000", true);
      annual(2023, "Portfolio", "0", "3000", true);
      // 2024: an HSA kept only as a category row, and a 401k with account rows.
      annual(2024, "HSA", "20000", "0", false);
      db.insert(schema.accountPerformance)
        .values({
          year: 2024,
          performanceAccountId: seedPerformanceAccount(db),
          institution: "Fidelity",
          accountLabel: "401k",
          beginningBalance: "100000",
          totalContributions: "0",
          yearlyGainLoss: "500",
          endingBalance: "100500",
          employerContributions: "0",
          fees: "0",
          distributions: "0",
          isActive: true,
          parentCategory: "Retirement",
        })
        .run();
      await caller.performance.finalizeYear({ year: 2024 });
      const rows = db
        .select()
        .from(schema.annualPerformance)
        .where(eq(schema.annualPerformance.year, 2024))
        .all();
      const portfolio = rows.find((r) => r.category === "Portfolio");
      expect(Number(portfolio?.endingBalance)).toBe(120500);
      expect(Number(portfolio?.yearlyGainLoss)).toBe(500);
      // Last year's Portfolio lifetime (the closed brokerage's 3,000) plus 500.
      expect(Number(portfolio?.lifetimeGains)).toBe(3500);
      const hsa = rows.find((r) => r.category === "HSA");
      expect(hsa?.isFinalized).toBe(true);
      expect(Number(hsa?.endingBalance)).toBe(20000);
    } finally {
      cleanup();
    }
  });

  // The year's record would store its cash and other liabilities without the missing
  // accounts: with no accounts fetched every mapped card is missing; with a fetched list,
  // each mapped account it lacks is.
  it.each([
    ["ynab", false, /^1 mapped credit card isn't in your budget app's/],
    ["actual", false, /^1 mapped credit card isn't in your budget app's/],
    [
      "ynab",
      true,
      /^1 mapped cash account and 1 mapped credit card aren't in your budget app's .* leave them out/,
    ],
    [
      "actual",
      true,
      /^1 mapped cash account and 1 mapped credit card aren't in your budget app's .* leave them out/,
    ],
  ] as const)(
    "%s (accounts fetched: %s): refuses while a mapped account isn't in the budget app's list",
    async (service, fetched, refusal) => {
      const { caller, db, cleanup } = await createTestCaller(adminSession);
      try {
        refusedFinalize(db, service, fetched);
        await expect(
          caller.performance.finalizeYear({ year: 2024 }),
        ).rejects.toThrow(refusal);
        const finalized = db
          .select()
          .from(schema.annualPerformance)
          .where(eq(schema.annualPerformance.year, 2024))
          .all();
        expect(finalized.some((r) => r.isFinalized)).toBe(false);
        expect(db.select().from(schema.netWorthAnnual).all()).toEqual([]);
      } finally {
        cleanup();
      }
    },
  );

  it("refuses the current year while the active Salary Profile has an entry it can't read, naming it", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      vi.spyOn(console, "log").mockImplementation(() => {});
      const personId = await seedPerson(db, "Odd Entry");
      const jobId = seedJob(db, personId, { employerName: "Odd Entry Co" });
      const profileId = seedSalaryProfile(db, {
        name: "Odd entry",
        // eslint-disable-next-line no-restricted-syntax -- a stored entry of another shape, as the column can hold it
        salaries: { [String(jobId)]: 7 as unknown as SalaryEntry },
      });
      db.delete(schema.appSettings)
        .where(eq(schema.appSettings.key, SK_ACTIVE_SALARY_PROFILE_ID))
        .run();
      seedAppSetting(db, SK_ACTIVE_SALARY_PROFILE_ID, profileId);
      db.insert(schema.accountPerformance)
        .values({
          year: TEST_NOW.getFullYear(),
          performanceAccountId: seedPerformanceAccount(db),
          institution: "Fidelity",
          accountLabel: "401k",
          beginningBalance: "1000",
          totalContributions: "0",
          yearlyGainLoss: "0",
          endingBalance: "1000",
          employerContributions: "0",
          fees: "0",
          distributions: "0",
          isActive: true,
          parentCategory: "Retirement",
        })
        .run();
      await expect(
        caller.performance.finalizeYear({ year: TEST_NOW.getFullYear() }),
      ).rejects.toThrow(
        /The saved salary for Odd Entry Co in Salary Profile "Odd entry" can't be read/,
      );
    } finally {
      vi.restoreAllMocks();
      cleanup();
    }
  });
});

describe("performance.computeSummary lifetime totals", () => {
  it("a category with no stored row in a finalized year still carries its gains forward", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      const hsa = seedPerformanceAccount(db, {
        institution: "Example HSA",
        accountType: "hsa",
        accountLabel: "HSA",
      });
      // 2024 was finalized before this HSA had an annual row of its own.
      db.insert(schema.annualPerformance)
        .values({
          year: 2024,
          category: "Portfolio",
          beginningBalance: "0",
          totalContributions: "0",
          yearlyGainLoss: "0",
          endingBalance: "0",
          lifetimeGains: "0",
          lifetimeContributions: "0",
          lifetimeMatch: "0",
          isFinalized: true,
        })
        .run();
      const year = (y: number, gain: string, end: string) =>
        db
          .insert(schema.accountPerformance)
          .values({
            year: y,
            performanceAccountId: hsa,
            institution: "Example HSA",
            accountLabel: "HSA",
            beginningBalance: "1000",
            totalContributions: "0",
            yearlyGainLoss: gain,
            endingBalance: end,
            employerContributions: "0",
            fees: "0",
            distributions: "0",
            isActive: true,
            parentCategory: "Retirement",
          })
          .run();
      year(2024, "100", "1100");
      year(2025, "50", "1150");
      const summary = await caller.performance.computeSummary();
      const hsa2025 = summary.annualRows.find(
        (r) => r.year === 2025 && r.category === "HSA",
      );
      expect(hsa2025?.lifetimeGains).toBe(150);
    } finally {
      cleanup();
    }
  });
});

describe("performance.computeSummary Retirement rollup", () => {
  it("has no lifetime of its own; the page's lifetime figures keep the All accounts row's", async () => {
    const { caller, db, cleanup } = await createTestCaller(adminSession);
    try {
      // Imported history: 2023 is the first year on file, and its stored
      // lifetime totals include the years before it.
      for (const category of ["401k/IRA", "Portfolio"])
        db.insert(schema.annualPerformance)
          .values({
            year: 2023,
            category,
            beginningBalance: "40000",
            totalContributions: "1000",
            yearlyGainLoss: "100",
            endingBalance: "41100",
            lifetimeGains: "5000",
            lifetimeContributions: "30000",
            lifetimeMatch: "2000",
            isFinalized: true,
          })
          .run();
      const summary = await caller.performance.computeSummary();
      const ret = summary.annualRows.find(
        (r) => r.year === 2023 && r.category === "Retirement",
      );
      expect(ret?.endingBalance).toBe(41100);
      expect(ret?.lifetimeGains).toBeNull();
      expect(ret?.lifetimeContributions).toBeNull();
      expect(ret?.lifetimeMatch).toBeNull();
      // The lifetime cards and Realized vs assumed read the Portfolio rows.
      expect(summary.lifetimeTotals).toMatchObject({
        gains: 5000,
        contributions: 30000,
        match: 2000,
      });
      const portfolio = summary.annualRows.find(
        (r) => r.year === 2023 && r.category === "Portfolio",
      );
      expect(portfolio).toMatchObject({
        lifetimeGains: 5000,
        annualReturnPct: expect.any(Number),
      });
    } finally {
      cleanup();
    }
  });
});
