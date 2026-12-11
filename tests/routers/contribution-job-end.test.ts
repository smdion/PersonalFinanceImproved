/**
 * The Contributions page's Year-End estimate for a job ending this year: the
 * year's actuals plus the job's own checks left, the engine's year-0 share
 * (jobChecksLeft). Fictional household.
 */
import "./setup-mocks";
import { vi, describe, it, expect, afterAll, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import {
  createTestCallerFor,
  seedContributionProfile,
  seedJob,
  seedPerformanceAccount,
  seedPerson,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";
import { contributionRouter } from "@/server/routers/contribution";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
  getClientForService: vi.fn().mockResolvedValue(null),
}));

describe("contribution summary — a job ending this year", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 3, 8, 12) });
  });
  afterAll(() => vi.useRealTimers());

  it("adds only the job's checks left to the year's actuals", async () => {
    // Biweekly from Jan 9, the job ends Jun 30, as of Apr 8: 13 checks this
    // year, 7 paid, 6 left (Apr 17 … Jun 26). 500 a check: the rest of the
    // year is 6 × 500 = 3,000, not the 19 paydays left in the year (9,500).
    const ctx = await createTestCaller();
    const { db } = ctx;
    const personId = await seedPerson(db, "Leaving Person", "1985-06-15");
    const jobId = seedJob(db, personId, {
      annualSalary: "100000",
      anchorPayDate: "2026-01-09",
      endDate: "2026-06-30",
    });
    const perfId = seedPerformanceAccount(db, { ownerPersonId: personId });
    db.insert(sqliteSchema.accountPerformance)
      .values({
        year: 2026,
        institution: "Example Bank",
        accountLabel: "Example 401k",
        performanceAccountId: perfId,
        beginningBalance: "0",
        totalContributions: "3500",
        employerContributions: "0",
        yearlyGainLoss: "0",
        endingBalance: "3500",
        parentCategory: "Retirement",
      } as typeof sqliteSchema.accountPerformance.$inferInsert)
      .run();
    const accountId = db
      .insert(sqliteSchema.contributionAccounts)
      .values({
        personId,
        jobId,
        accountType: "401k",
        parentCategory: "Retirement",
        taxTreatment: "pre_tax",
        employerMatchType: "none",
        isActive: true,
        performanceAccountId: perfId,
      })
      .returning({ id: sqliteSchema.contributionAccounts.id })
      .get().id;
    const profileId = seedContributionProfile(db, {
      name: "Leaving profile",
      contributionActiveFields: {
        contributionAccounts: {
          [String(accountId)]: {
            contributionValue: "500",
            contributionMethod: "fixed_per_period",
          },
        },
        deductions: {},
      },
    });
    db.delete(sqliteSchema.appSettings)
      .where(eq(sqliteSchema.appSettings.key, SK_ACTIVE_CONTRIB_PROFILE_ID))
      .run();
    db.insert(sqliteSchema.appSettings)
      .values({ key: SK_ACTIVE_CONTRIB_PROFILE_ID, value: profileId })
      .run();

    const result = await ctx.caller.contribution.computeSummary({
      contributionProfileId: profileId,
    });
    ctx.cleanup();
    const person = result.people.find((p) => p.person.id === personId)!;
    // The checks left that milestones spread an IRS-limit gap over.
    expect(person.checksLeft).toBe(6);
    const { projected, ytd, blended } = person.accountTypes[0]!.views;
    // Projected is this tax year's elections: 13 checks × 500.
    expect(projected.employeeContrib).toBeCloseTo(6_500, 0);
    // The Year-End estimate is the year's actuals plus the checks left.
    expect(blended.employeeContrib - ytd.employeeContrib).toBeCloseTo(3_000, 0);
  });
});
