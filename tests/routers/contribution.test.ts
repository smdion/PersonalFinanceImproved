/**
 * Contribution router integration tests.
 *
 * Tests the contribution computation pipeline with various data states.
 */
import "./setup-mocks";
import type { SalaryEntry } from "@/lib/db/shapes/salary-entry-defaults";
import { vi, describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  createTestCallerFor,
  seedPerson,
  seedJob,
  seedPerformanceAccount,
  seedContributionProfile,
  seedSalaryProfile,
  viewerSession,
} from "./setup";
import * as schema from "@/lib/db/schema-sqlite";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { eq } from "drizzle-orm";
import { contributionRouter } from "@/server/routers/contribution";
import { SK_TAX_FILING_STATUS } from "@/lib/constants/settings-keys";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
  getClientForService: vi.fn().mockResolvedValue(null),
}));

type TestDb = BetterSQLite3Database<typeof schema>;

/** A complete 16-field Salary Profile entry — every field required. */
function completeSalaryEntry(
  overrides: Partial<SalaryEntry> = {},
): SalaryEntry {
  return {
    extraPaycheckRouting: null,
    salary: 0,
    bonusPercent: 0,
    bonusMultiplier: 1,
    monthsInBonusYear: 12,
    bonusOverride: null,
    payPeriod: "biweekly" as const,
    payWeek: "na" as const,
    anchorPayDate: null,
    budgetPeriodsPerMonth: null,
    w4FilingStatus: "MFJ" as const,
    w4Box2cChecked: false,
    additionalFedWithholding: 0,
    bonusMonth: null,
    bonusDayOfMonth: null,
    ...overrides,
  };
}

describe("contribution router", () => {
  let caller: Awaited<ReturnType<typeof createTestCaller>>["caller"];
  let db: TestDb;
  let cleanup: () => void;
  /**
   * Accounts carry no value of their own — every test's contribution value
   * lives in this one shared Contribution Profile's active fields instead.
   * `computeSummary()` below defaults to it so existing test bodies don't
   * each need to know or care about profile plumbing.
   */
  let defaultProfileId: number;

  beforeAll(async () => {
    const ctx = await createTestCaller();
    caller = ctx.caller;
    db = ctx.db;
    cleanup = ctx.cleanup;
    defaultProfileId = seedContributionProfile(db, {
      name: "Default Test Profile",
      contributionActiveFields: { contributionAccounts: {} },
    });
  });

  afterAll(() => cleanup());

  /** Insert a contribution account, giving it a value via the shared default
   * Contribution Profile's active fields (accounts carry no value of their
   * own anymore). */
  function insertContribAccount(
    dbArg: TestDb,
    overrides: Partial<typeof schema.contributionAccounts.$inferInsert> & {
      personId: number | null;
      accountType: string;
      /** Also taken from bonus checks (this profile's election). */
      fromBonus?: boolean;
      /** Written to the default profile's active fields, not the account. */
      contributionValue?: string | number;
      contributionMethod?: string;
    },
  ): number {
    const { contributionValue, contributionMethod, fromBonus, ...rest } =
      overrides;
    const result = dbArg
      .insert(schema.contributionAccounts)
      .values({
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
        isActive: true,
        ownership: "individual",
        priorYearContribAmount: "0",
        ...rest,
      })
      .returning({ id: schema.contributionAccounts.id })
      .get();
    const value = contributionValue ?? "10";
    const method = contributionMethod ?? "percent_of_salary";
    const profile = dbArg
      .select()
      .from(schema.contributionProfiles)
      .where(eq(schema.contributionProfiles.id, defaultProfileId))
      .get()!;
    const activeFields = profile.contributionActiveFields as {
      contributionAccounts: Record<string, Record<string, unknown>>;
      jobs: Record<string, Record<string, unknown>>;
    };
    dbArg
      .update(schema.contributionProfiles)
      .set({
        contributionActiveFields: {
          ...activeFields,
          contributionAccounts: {
            ...activeFields.contributionAccounts,
            [String(result.id)]: {
              contributionValue: String(value),
              contributionMethod: String(method),
              ...(fromBonus ? { fromBonus: true } : {}),
            },
          },
        },
      })
      .where(eq(schema.contributionProfiles.id, defaultProfileId))
      .run();
    return result.id;
  }

  /** computeSummary defaulting to the shared default Contribution Profile —
   * pass an explicit contributionProfileId to override it. */
  function computeSummary(
    input: Parameters<typeof caller.contribution.computeSummary>[0] = {},
  ) {
    return caller.contribution.computeSummary({
      contributionProfileId: defaultProfileId,
      ...input,
    });
  }

  describe("computeSummary — empty state", () => {
    it("returns empty when no people exist", async () => {
      const result = await computeSummary();
      expect(result).toBeDefined();
      expect(result.people).toEqual([]);
      expect(result.limits).toBeDefined();
      expect(result.jointAccountTypes).toEqual([]);
      expect(result.jointTotals).toEqual({
        totalWithoutMatch: 0,
        totalWithMatch: 0,
      });
    });
  });

  describe("computeSummary — person without job", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "No-Job Person", "1985-06-15");
    });

    it("returns person with zero salary and empty accounts", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      expect(person!.salary).toBe(0);
      expect(person!.accountTypes).toEqual([]);
      expect(person!.perContribData).toEqual([]);
      expect(person!.result).toBeNull();
      const zeroView = {
        retirementWithoutMatch: 0,
        retirementWithMatch: 0,
        portfolioWithoutMatch: 0,
        portfolioWithMatch: 0,
        totalWithoutMatch: 0,
        totalWithMatch: 0,
        compensation: 0,
      };
      expect(person!.totals).toEqual({
        views: {
          projected: zeroView,
          blended: zeroView,
          ytd: zeroView,
        },
        ytdActualRetirement: 0,
        ytdActualPortfolio: 0,
        ytdActualRetirementMatch: 0,
        ytdActualPortfolioMatch: 0,
      });
    });
  });

  describe("computeSummary — person with job, no contributions", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Job-No-Contrib", "1988-03-10");
      seedJob(db, personId, { annualSalary: "100000" });
    });

    it("returns person with salary but empty account types", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      expect(person!.salary).toBe(100000);
      expect(person!.accountTypes).toEqual([]);
      expect(person!.perContribData).toEqual([]);
      expect(person!.totals.views.projected.totalWithoutMatch).toBe(0);
      expect(person!.totals.views.projected.totalWithMatch).toBe(0);
    });

    it("returns periodsPerYear based on pay period", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      // biweekly = 26 periods
      expect(person!.periodsPerYear).toBe(26);
    });
  });

  describe("computeSummary — a Salary Profile entry it can't read", () => {
    it("names the job in the page's notes", async () => {
      const personId = await seedPerson(db, "Odd-Entry Person", "1986-02-02");
      const jobId = seedJob(db, personId, { employerName: "Odd Entry Co" });
      const salaryProfileId = seedSalaryProfile(db, {
        name: "Odd entries",
        salaries: {
          [String(jobId)]: completeSalaryEntry({
            salary: 90000,
            // eslint-disable-next-line no-restricted-syntax -- a pay schedule of another shape, as the column can hold it
            payPeriod: "fortnightly" as unknown as SalaryEntry["payPeriod"],
          }),
        },
      });
      vi.spyOn(console, "log").mockImplementation(() => {});
      const result = await computeSummary({ salaryProfileId });
      vi.restoreAllMocks();
      expect(result.unknownTypeNotes).toEqual([
        expect.stringContaining(
          'salary for Odd Entry Co in Salary Profile "Odd entries"',
        ),
      ]);
    });
  });

  describe("computeSummary — 401k contribution (percent_of_salary)", () => {
    let personId: number;
    let jobId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "401k-Pct", "1990-01-01");
      jobId = seedJob(db, personId, { annualSalary: "120000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "10",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("computes annual contribution as percentage of salary", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      // 10% of 120000 = 12000
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      expect(acctType!.employeeContrib).toBe(12000);
      expect(acctType!.parentCategory).toBe("Retirement");
      expect(acctType!.tradContrib).toBe(12000);
      expect(acctType!.taxFreeContrib).toBe(0);
    });

    it("computes IRS limit and funding percentage", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // 2026 limit is 24500
      expect(acctType!.limit).toBe(24500);
      expect(acctType!.hsaCoverageType).toBeNull();
      // fundingPct = 12000 / 24500
      expect(acctType!.views.projected.fundingPct).toBeCloseTo(
        12000 / 24500,
        4,
      );
      expect(acctType!.views.projected.fundingMissing).toBe(24500 - 12000);
    });

    it("computes pctOfSalaryToMax", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // missing = 24500 - 12000 = 12500
      // pctOfSalaryToMax = (12500 / 120000) * 100 = 10.42 (rounded)
      expect(acctType!.views.projected.pctOfSalaryToMax).toBeGreaterThan(0);
      expect(acctType!.currentPctOfSalary).toBeCloseTo(10, 1);
    });

    it("includes perContribData for each raw contribution", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.perContribData.length).toBeGreaterThanOrEqual(1);
      const pcd = person!.perContribData[0]!;
      expect(pcd.annualAmount).toBe(12000);
      expect(pcd.limit).toBe(24500);
      expect(pcd.limitGroup).toBe("401k");
    });

    it("computes retirement totals correctly", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.totals.views.projected.retirementWithoutMatch).toBe(12000);
      expect(person!.totals.views.projected.retirementWithMatch).toBe(12000);
      expect(person!.totals.views.projected.portfolioWithoutMatch).toBe(0);
      expect(person!.totals.views.projected.totalWithoutMatch).toBe(12000);
    });
  });

  describe("computeSummary — 401k with employer match", () => {
    let personId: number;
    let jobId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "401k-Match", "1990-05-20");
      jobId = seedJob(db, personId, { annualSalary: "100000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "6",
        taxTreatment: "pre_tax",
        employerMatchType: "percent_of_contribution",
        employerMatchValue: "50",
        employerMaxMatchPct: "0.06",
        parentCategory: "Retirement",
      });
    });

    it("computes employer match amount", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // 6% of 100000 = 6000 employee
      expect(acctType!.employeeContrib).toBe(6000);
      // Match: 50% of first 6% = 50% of 6000 = 3000
      expect(acctType!.employerMatch).toBe(3000);
      expect(acctType!.totalContrib).toBe(9000);
    });

    it("includes match in retirementWithMatch total", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.totals.views.projected.retirementWithoutMatch).toBe(6000);
      expect(person!.totals.views.projected.retirementWithMatch).toBe(9000);
    });
  });

  describe("computeSummary — Roth 401k (tax_free treatment)", () => {
    let personId: number;
    let jobId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Roth-401k", "1992-08-15");
      jobId = seedJob(db, personId, { annualSalary: "80000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "5",
        taxTreatment: "tax_free",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("classifies Roth contribution as taxFreeContrib", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // 5% of 80000 = 4000
      expect(acctType!.taxFreeContrib).toBe(4000);
      expect(acctType!.tradContrib).toBe(0);
    });
  });

  describe("computeSummary — fixed_per_period contribution method", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Fixed-Period", "1985-02-28");
      const jobId = seedJob(db, personId, {
        annualSalary: "90000",
        payPeriod: "biweekly",
      });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "fixed_per_period",
        contributionValue: "500",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("computes annual contribution as value * periodsPerYear", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // 500 per period * 26 periods = 13000
      expect(acctType!.employeeContrib).toBe(13000);
    });
  });

  describe("computeSummary — fixed_annual contribution method", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Fixed-Annual", "1980-11-05");
      const jobId = seedJob(db, personId, { annualSalary: "150000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "fixed_annual",
        contributionValue: "20000",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("uses fixed annual value directly", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      expect(acctType!.employeeContrib).toBe(20000);
    });
  });

  describe("computeSummary — IRA contribution", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "IRA-Person", "1987-04-12");
      seedJob(db, personId, { annualSalary: "100000" });
      // IRA is a personal (non-job) contribution
      insertContribAccount(db, {
        personId,
        jobId: null,
        accountType: "ira",
        contributionMethod: "fixed_annual",
        contributionValue: "7000",
        taxTreatment: "tax_free",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("includes IRA in account types with IRS limit", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const iraAcct = person!.accountTypes.find((a) => a.categoryKey === "ira");
      expect(iraAcct).toBeDefined();
      expect(iraAcct!.employeeContrib).toBe(7000);
      // 2026 IRA limit = 7500
      expect(iraAcct!.limit).toBe(7500);
      expect(iraAcct!.taxFreeContrib).toBe(7000);
    });

    it("includes IRA in perContribData", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const iraPcd = person!.perContribData.find(
        (pcd) => pcd.limitGroup === "ira",
      );
      expect(iraPcd).toBeDefined();
      expect(iraPcd!.annualAmount).toBe(7000);
      expect(iraPcd!.limit).toBe(7500);
    });
  });

  describe("computeSummary — HSA contribution with coverage type", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "HSA-Family", "1983-07-20");
      const jobId = seedJob(db, personId, { annualSalary: "110000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "hsa",
        contributionMethod: "fixed_annual",
        contributionValue: "7000",
        taxTreatment: "tax_free",
        employerMatchType: "fixed_annual",
        employerMatchValue: "1000",
        hsaCoverageType: "family",
        parentCategory: "Retirement",
      });
    });

    it("resolves family HSA limit", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const hsaAcct = person!.accountTypes.find((a) => a.categoryKey === "hsa");
      expect(hsaAcct).toBeDefined();
      // 2026 family HSA limit = 8750
      expect(hsaAcct!.limit).toBe(8750);
      // Milestones reads the coverage to decide whether the limit is shared.
      expect(hsaAcct!.hsaCoverageType).toBe("family");
      expect(hsaAcct!.employeeContrib).toBe(7000);
      expect(hsaAcct!.employerMatch).toBe(1000);
    });
  });

  describe("computeSummary — two HSA rows, self-only listed first", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "HSA-Two-Rows", "1984-03-02");
      const jobId = seedJob(db, personId, { annualSalary: "90000" });
      for (const hsaCoverageType of ["self_only", "family"] as const)
        insertContribAccount(db, {
          personId,
          jobId,
          accountType: "hsa",
          contributionMethod: "fixed_annual",
          contributionValue: "1000",
          taxTreatment: "tax_free",
          employerMatchType: "none",
          hsaCoverageType,
          parentCategory: "Retirement",
        });
    });

    it("the limit follows the coverage the label shows (family)", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const hsa = person!.accountTypes.find((a) => a.categoryKey === "hsa")!;
      expect(hsa.hsaCoverageType).toBe("family");
      expect(hsa.limit).toBe(8750);
    });
  });

  describe("computeSummary — brokerage (overflow target) contribution", () => {
    let personId: number;
    let perfAcctId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Brokerage-Person", "1991-09-01");
      seedJob(db, personId, { annualSalary: "130000" });
      perfAcctId = seedPerformanceAccount(db, {
        institution: "Vanguard",
        accountType: "brokerage",
        parentCategory: "Portfolio",
        accountLabel: "Vanguard Long Term Brokerage",
      });
      insertContribAccount(db, {
        personId,
        jobId: null,
        accountType: "brokerage",
        contributionMethod: "fixed_monthly",
        contributionValue: "1000",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        parentCategory: "Portfolio",
        performanceAccountId: perfAcctId,
      });
    });

    it("computes brokerage contribution as fixed_monthly * 12", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      // Brokerage is overflow target — display name comes from perf account
      const brokAcct = person!.accountTypes.find(
        (a) => a.parentCategory === "Portfolio",
      );
      expect(brokAcct).toBeDefined();
      // 1000 * 12 = 12000
      expect(brokAcct!.employeeContrib).toBe(12000);
      expect(brokAcct!.limit).toBe(0); // no IRS limit
    });

    it("includes portfolio totals", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.totals.views.projected.portfolioWithoutMatch).toBe(12000);
      expect(person!.totals.views.projected.portfolioWithMatch).toBe(12000);
    });
  });

  describe("computeSummary — multiple account types for same person", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Multi-Acct", "1988-12-25");
      const jobId = seedJob(db, personId, { annualSalary: "150000" });
      // 401k
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "15",
        taxTreatment: "pre_tax",
        employerMatchType: "percent_of_contribution",
        employerMatchValue: "100",
        employerMaxMatchPct: "0.03",
        parentCategory: "Retirement",
      });
      // IRA
      insertContribAccount(db, {
        personId,
        jobId: null,
        accountType: "ira",
        contributionMethod: "fixed_annual",
        contributionValue: "7000",
        taxTreatment: "tax_free",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
      // Brokerage
      insertContribAccount(db, {
        personId,
        jobId: null,
        accountType: "brokerage",
        contributionMethod: "fixed_monthly",
        contributionValue: "500",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        parentCategory: "Portfolio",
      });
    });

    it("returns all account types", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.accountTypes.length).toBeGreaterThanOrEqual(3);
    });

    it("sums retirement and portfolio totals separately", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      // 401k: 15% of 150000 = 22500 employee + 100% match on first 3% = 4500 match
      // IRA: 7000
      // Brokerage: 500 * 12 = 6000
      expect(person!.totals.views.projected.retirementWithoutMatch).toBe(
        22500 + 7000,
      );
      expect(person!.totals.views.projected.retirementWithMatch).toBe(
        22500 + 4500 + 7000,
      );
      expect(person!.totals.views.projected.portfolioWithoutMatch).toBe(6000);
      expect(person!.totals.views.projected.totalWithoutMatch).toBe(
        22500 + 7000 + 6000,
      );
    });

    it("includes perContribData for all contributions", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.perContribData.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe("computeSummary — catchup contribution for age 50+", () => {
    let personId: number;

    beforeAll(async () => {
      // Born 1974 → age 52 in 2026
      personId = await seedPerson(db, "Catchup-Person", "1974-01-15");
      const jobId = seedJob(db, personId, { annualSalary: "200000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "20",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("applies catchup limit for age 50+", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // 2026: base 24500 + catchup 8000 = 32500
      expect(acctType!.limit).toBe(24500 + 8000);
    });
  });

  describe("computeSummary — super catchup for age 60-63", () => {
    let personId: number;

    beforeAll(async () => {
      // Born 1964 → age 62 in 2026 (within 60-63 super catchup range)
      personId = await seedPerson(db, "SuperCatchup", "1964-06-01");
      const jobId = seedJob(db, personId, { annualSalary: "200000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "20",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("applies super catchup limit for age 60-63", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // 2026: base 24500 + super catchup 11250 = 35750
      expect(acctType!.limit).toBe(24500 + 11250);
    });
  });

  describe("computeSummary — joint ownership contribution", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Joint-Person", "1988-08-08");
      seedJob(db, personId, { annualSalary: "100000" });
      insertContribAccount(db, {
        personId,
        accountType: "brokerage",
        contributionMethod: "fixed_monthly",
        contributionValue: "2000",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        parentCategory: "Portfolio",
        ownership: "joint",
      });
      insertContribAccount(db, {
        personId,
        accountType: "brokerage",
        contributionMethod: "fixed_annual",
        contributionValue: "6000",
        taxTreatment: "after_tax",
        employerMatchType: "dollar_match",
        employerMatchValue: "1500",
        parentCategory: "Retirement",
        ownership: "joint",
      });
    });

    it("counts a joint account's dollar match: $1,500 a year, not $0", async () => {
      const result = await computeSummary();
      const joint = result.jointAccountTypes.find(
        (a) => a.employeeContrib === 6000,
      );
      expect(joint?.employerMatch).toBe(1500);
      expect(joint?.totalContrib).toBe(7500);
    });

    it("includes joint accounts in jointAccountTypes", async () => {
      const result = await computeSummary();
      expect(result.jointAccountTypes.length).toBeGreaterThanOrEqual(1);
      const joint = result.jointAccountTypes.find((a) => a.isJoint === true);
      expect(joint).toBeDefined();
      // fixed_monthly: 2000 * 12 = 24000
      expect(joint!.employeeContrib).toBe(24000);
    });

    it("computes joint totals", async () => {
      const result = await computeSummary();
      expect(result.jointTotals.totalWithoutMatch).toBeGreaterThanOrEqual(
        24000,
      );
    });
  });

  describe("computeSummary — a joint account tied to a job", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Joint-Job-Person", "1987-07-07");
      const jobId = seedJob(db, personId, { annualSalary: "90000" });
      insertContribAccount(db, {
        personId: null,
        jobId,
        accountType: "brokerage",
        contributionMethod: "fixed_annual",
        contributionValue: "3333",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        parentCategory: "Portfolio",
        ownership: "joint",
      });
    });

    it("counts once, in its job's rows, and leaves the joint totals", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const brokerage = person!.accountTypes.find(
        (a) => a.categoryKey === "brokerage",
      );
      expect(brokerage?.employeeContrib).toBe(3333);
      expect(
        result.jointAccountTypes.some((a) => a.employeeContrib === 3333),
      ).toBe(false);
    });
  });

  describe("computeSummary — inactive contribution excluded", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Inactive-Contrib", "1995-01-01");
      const jobId = seedJob(db, personId, { annualSalary: "80000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "5",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
        isActive: false,
      });
    });

    it("does not include inactive contributions", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      // Person should have no active contribution accounts
      const _acctTypes401k = person!.accountTypes.filter(
        (a) => a.categoryKey === "401k",
      );
      // The person's own 401k should not show because isActive=false
      // (there may be other people's 401k accounts, so check this person's totals)
      expect(person!.totals.views.projected.retirementWithoutMatch).toBe(0);
    });
  });

  describe("computeSummary — bonus contribution", () => {
    let personId: number;
    let bonusSalaryProfileId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Bonus-Person", "1990-06-15");
      const jobId = seedJob(db, personId, {
        annualSalary: "120000",
      });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "8",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
        fromBonus: true,
      });
      // Bonus terms have no live value on the job any more — only a Salary
      // Profile pin resolves them.
      bonusSalaryProfileId = seedSalaryProfile(db, {
        name: `bonus-salary-profile-${Date.now()}`,
        salaries: {
          [String(jobId)]: completeSalaryEntry({
            salary: 120000,
            bonusPercent: 0.1,
            bonusMultiplier: 1,
          }),
        },
      });
    });

    it("includes bonus contribution estimate in 401k", async () => {
      const result = await computeSummary({
        salaryProfileId: bonusSalaryProfileId,
      });
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      expect(person!.bonusGross).toBeGreaterThan(0);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // The account is taken from bonus checks (fromBonus).
      expect(acctType!.bonusContrib).toBeGreaterThan(0);
    });
  });

  describe("computeSummary — person with ended job (no active job)", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Ended-Job", "1990-01-01");
      seedJob(db, personId, {
        annualSalary: "100000",
        endDate: "2025-12-31",
      });
    });

    it("returns zero salary when only job is ended", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      expect(person!.salary).toBe(0);
      expect(person!.result).toBeNull();
    });
  });

  describe("computeSummary — performance account label in display", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "PerfAcct-Label", "1991-03-15");
      seedJob(db, personId, { annualSalary: "100000" });
      const perfId = seedPerformanceAccount(db, {
        institution: "Fidelity",
        accountType: "brokerage",
        parentCategory: "Portfolio",
        accountLabel: "Fidelity Growth Brokerage",
        displayName: "Fidelity Growth Brokerage",
      });
      insertContribAccount(db, {
        personId,
        jobId: null,
        accountType: "brokerage",
        contributionMethod: "fixed_monthly",
        contributionValue: "300",
        taxTreatment: "after_tax",
        employerMatchType: "none",
        parentCategory: "Portfolio",
        performanceAccountId: perfId,
      });
    });

    it("uses performance account label for brokerage display name", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const brokAcct = person!.accountTypes.find(
        (a) => a.parentCategory === "Portfolio",
      );
      expect(brokAcct).toBeDefined();
      // The display name should be derived from the performance account
      expect(brokAcct!.accountType).toBeTruthy();
    });
  });

  describe("computeSummary — contribution + salary profile overrides", () => {
    let personId: number;
    let profileId: number;
    let salaryProfileId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Profile-Override", "1990-01-01");
      const jobId = seedJob(db, personId, { annualSalary: "100000" });
      const contribId = insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "5",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
      profileId = seedContributionProfile(db, {
        name: `test-profile-${Date.now()}`,
        contributionActiveFields: {
          contributionAccounts: {
            [String(contribId)]: {
              contributionValue: "15",
              contributionMethod: "percent_of_salary",
            },
          },
        },
      });
      salaryProfileId = seedSalaryProfile(db, {
        name: `test-salary-profile-${Date.now()}`,
        salaries: {
          [String(jobId)]: completeSalaryEntry({ salary: 180000 }),
        },
      });
    });

    it("a Contribution Profile alone changes contributions, not salary", async () => {
      const result = await computeSummary({
        contributionProfileId: profileId,
      });
      const person = result.people.find((p) => p.person.id === personId);
      expect(person).toBeDefined();
      // Salary is a separate axis now — untouched by the contribution profile.
      expect(person!.salary).toBe(100000);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      // 15% of the live 100000 = 15000
      expect(acctType!.employeeContrib).toBe(15000);
    });

    it("a Salary Profile alone changes salary, not contribution rates", async () => {
      const result = await computeSummary({
        salaryProfileId,
      });
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.salary).toBe(180000);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      // live 5% of 180000 = 9000
      expect(acctType!.employeeContrib).toBe(9000);
    });

    it("both axes compose independently", async () => {
      const result = await computeSummary({
        contributionProfileId: profileId,
        salaryProfileId,
      });
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.salary).toBe(180000);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      // 15% of 180000 = 27000 — both axes applied — which is over the
      // person's 401(k) limit, so the summary shows the capped 24,500.
      expect(acctType!.employeeContrib).toBe(24500);
    });
  });

  describe("computeSummary — limits record returned", () => {
    it("returns current year IRS limits", async () => {
      const result = await computeSummary();
      expect(result.limits).toBeDefined();
      expect(result.limits["401k_employee_limit"]).toBe(24500);
      expect(result.limits["ira_limit"]).toBe(7500);
      expect(result.limits["hsa_family_limit"]).toBe(8750);
    });
  });

  describe("computeSummary — result field from calculateContributions", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Calc-Result", "1990-01-01");
      const jobId = seedJob(db, personId, { annualSalary: "100000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "10",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("includes non-null result when person has active job and contributions", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.result).not.toBeNull();
    });
  });

  describe("computeSummary — fixed_annual employer match", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "FixedMatch", "1990-01-01");
      const jobId = seedJob(db, personId, { annualSalary: "100000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "5",
        taxTreatment: "pre_tax",
        employerMatchType: "fixed_annual",
        employerMatchValue: "2500",
        parentCategory: "Retirement",
      });
    });

    it("includes fixed annual employer match", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      expect(acctType).toBeDefined();
      expect(acctType!.employerMatch).toBe(2500);
      expect(acctType!.totalContrib).toBe(5000 + 2500);
    });
  });

  describe("computeSummary — sibling contribution in same limit group", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Sibling-Contribs", "1990-01-01");
      const jobId = seedJob(db, personId, { annualSalary: "100000" });
      // Two separate 401k contributions for the same person/job
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "5",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "3",
        taxTreatment: "tax_free",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
    });

    it("computes siblingAnnualTotal for contributions in same limit group", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      // Both are in 401k limit group — each should have sibling total of the other
      const pcds = person!.perContribData.filter(
        (pcd) => pcd.limitGroup === "401k",
      );
      expect(pcds.length).toBe(2);
      // The first (5% = 5000) should have sibling = 3000
      // The second (3% = 3000) should have sibling = 5000
      const amounts = pcds.map((p) => p.annualAmount).sort();
      const siblings = pcds.map((p) => p.siblingAnnualTotal).sort();
      expect(amounts).toEqual([3000, 5000]);
      expect(siblings).toEqual([3000, 5000]);
    });

    it("aggregates both into single 401k account type", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctTypes401k = person!.accountTypes.filter(
        (a) => a.categoryKey === "401k",
      );
      // They should be grouped into a single entry
      expect(acctTypes401k.length).toBe(1);
      expect(acctTypes401k[0]!.employeeContrib).toBe(8000);
      expect(acctTypes401k[0]!.tradContrib).toBe(5000);
      expect(acctTypes401k[0]!.taxFreeContrib).toBe(3000);
    });
  });

  describe("computeSummary — pay period variants", () => {
    it("uses 24 periods for semimonthly", async () => {
      const personId = await seedPerson(db, "Semimonthly", "1990-01-01");
      const jobId = seedJob(db, personId, {
        annualSalary: "120000",
        payPeriod: "semimonthly",
      });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "fixed_per_period",
        contributionValue: "500",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
      });
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      expect(person!.periodsPerYear).toBe(24);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k",
      );
      // 500 * 24 = 12000
      expect(acctType!.employeeContrib).toBe(12000);
    });
  });

  describe("auth", () => {
    it("viewer can read contribution data", async () => {
      const { caller: viewerCaller, cleanup: vc } =
        await createTestCaller(viewerSession);
      try {
        const result = await viewerCaller.contribution.computeSummary();
        expect(result).toBeDefined();
      } finally {
        vc();
      }
    });
  });

  describe("computeSummary — allocation priority and target annual", () => {
    let personId: number;

    beforeAll(async () => {
      personId = await seedPerson(db, "Priority-Target", "1990-01-01");
      const jobId = seedJob(db, personId, { annualSalary: "100000" });
      insertContribAccount(db, {
        personId,
        jobId,
        accountType: "401k",
        contributionMethod: "percent_of_salary",
        contributionValue: "10",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        parentCategory: "Retirement",
        targetAnnual: "20000",
        allocationPriority: 1,
      });
    });

    it("includes targetAnnual and allocationPriority in snapshot", async () => {
      const result = await computeSummary();
      const person = result.people.find((p) => p.person.id === personId);
      const acctType = person!.accountTypes.find(
        (a) => a.categoryKey === "401k" && a.targetAnnual === 20000,
      );
      expect(acctType).toBeDefined();
      expect(acctType!.targetAnnual).toBe(20000);
      expect(acctType!.allocationPriority).toBe(1);
    });
  });
});

describe("computeSummary — married, a Self Only spouse whose partner is on Family", () => {
  /** Alex (Self Only) and Sam (Family), MFJ, $1,000 a year each into an HSA. */
  async function marriedHsa(
    t: Awaited<ReturnType<typeof createTestCaller>>,
    samBirthDate: string,
  ) {
    const alex = await seedPerson(t.db, "Alex", "1984-03-02");
    const sam = await seedPerson(t.db, "Sam", samBirthDate);
    const ids = (
      [
        [alex, "self_only"],
        [sam, "family"],
      ] as const
    ).map(([personId, hsaCoverageType]) =>
      t.db
        .insert(schema.contributionAccounts)
        .values({
          personId,
          jobId: seedJob(t.db, personId, { annualSalary: "90000" }),
          accountType: "hsa",
          taxTreatment: "tax_free",
          employerMatchType: "none",
          hsaCoverageType,
          parentCategory: "Retirement",
          isActive: true,
          ownership: "individual",
          priorYearContribAmount: "0",
        })
        .returning({ id: schema.contributionAccounts.id })
        .get(),
    );
    const profileId = seedContributionProfile(t.db, {
      name: "HSA Profile",
      contributionActiveFields: {
        contributionAccounts: Object.fromEntries(
          ids.map(({ id }) => [
            String(id),
            { contributionValue: "1000", contributionMethod: "fixed_annual" },
          ]),
        ),
      },
    });
    t.db
      .insert(schema.appSettings)
      .values({ key: SK_TAX_FILING_STATUS, value: "MFJ" })
      .run();

    const result = await t.caller.contribution.computeSummary({
      contributionProfileId: profileId,
    });
    expect(result.filingStatus).toBe("MFJ");
    const personOf = (who: "alex" | "sam") =>
      result.people.find((p) => p.person.id === (who === "alex" ? alex : sam))!;
    return {
      hsaOf: (who: "alex" | "sam") =>
        personOf(who).accountTypes.find((a) => a.categoryKey === "hsa")!,
      // Each person's one HSA row: the card's limit and the money beside it.
      cardOf: (who: "alex" | "sam") => personOf(who).perContribData[0]!,
    };
  }

  it("sizes each HSA card at the Family limit, the spouse's money beside its own", async () => {
    const t = await createTestCaller();
    try {
      const { cardOf } = await marriedHsa(t, "1985-07-20");
      for (const who of ["alex", "sam"] as const)
        expect(cardOf(who)).toMatchObject({
          limit: 8750,
          siblingAnnualTotal: 1000,
        });
    } finally {
      t.cleanup();
    }
  });

  it("shows the Family limit the cap sizes both spouses at, and the room both leave", async () => {
    const t = await createTestCaller();
    try {
      const { hsaOf } = await marriedHsa(t, "1985-07-20");
      // 2026's family limit, the one the cap and the projection read; the
      // row's own coverage stays Self Only.
      expect(hsaOf("alex").limit).toBe(8750);
      expect(hsaOf("alex").hsaCoverageType).toBe("self_only");
      expect(hsaOf("sam").limit).toBe(8750);
      // The room is the shared limit less both spouses' money ($1,000 each).
      for (const who of ["alex", "sam"] as const) {
        const room = hsaOf(who).views.projected;
        expect(room.fundingMissing).toBe(6750);
        expect(room.fundingPct).toBeCloseTo(2000 / 8750, 10);
      }
    } finally {
      t.cleanup();
    }
  });

  it("takes nothing off the other's room for money inside a spouse's own catch-up", async () => {
    const t = await createTestCaller();
    try {
      // Sam is 57: 2026's $1,000 HSA catch-up holds all of Sam's $1,000.
      const { hsaOf } = await marriedHsa(t, "1969-07-20");
      expect(hsaOf("alex").views.projected.fundingMissing).toBe(7750);
      expect(hsaOf("sam").limit).toBe(9750);
      // Sam's room: $9,750 less Sam's $1,000 and Alex's $1,000.
      expect(hsaOf("sam").views.projected.fundingMissing).toBe(7750);
    } finally {
      t.cleanup();
    }
  });
});
