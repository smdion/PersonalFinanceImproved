/** The Contributions page's Projected view is this tax year's money, as the cap pass counts it: a
 *  job's rows put in its checks this year, with their match, the savings-rate pay and the
 *  per-paycheck divisor on the same checks. Invented household and amounts only. */
import "./setup-mocks";
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  adminSession,
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerformanceAccount,
  seedPerson,
} from "./setup";
import * as sqliteSchema from "@/lib/db/schema-sqlite";
import { contributionRouter } from "@/server/routers/contribution";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
});

const AS_OF = new Date("2026-03-07T12:00:00");

afterEach(() => vi.useRealTimers());

type RowSpec = {
  /** The row's own columns; `jobId: null` is a row with no job of its own. */
  row?: Parameters<typeof seedContributionAccount>[1];
  /** The Contribution Profile's fields for the row. */
  fields: Record<string, unknown>;
  /** This year's contributions so far, on a tracked account of its own. */
  actual?: string;
};

/** A tracked 401(k) account holding `actual` of this year's contributions. */
function trackedAccount(
  db: Parameters<typeof seedPerformanceAccount>[0],
  ownerPersonId: number,
  actual: string,
) {
  const performanceAccountId = seedPerformanceAccount(db, {
    ownerPersonId,
    institution: "Example Bank",
  });
  db.insert(sqliteSchema.accountPerformance)
    .values({
      year: 2026,
      institution: "Example Bank",
      accountLabel: "Example 401k",
      performanceAccountId,
      beginningBalance: "0",
      totalContributions: actual,
      employerContributions: "0",
      yearlyGainLoss: "0",
      endingBalance: actual,
      parentCategory: "Retirement",
    } as typeof sqliteSchema.accountPerformance.$inferInsert)
    .run();
  return performanceAccountId;
}

/** One person on a monthly $240,000 job (its columns as given) with the given rows (each on the
 *  job unless it says otherwise); the summary's person. */
async function summaryFor(
  job: Parameters<typeof seedJob>[2],
  rows: readonly RowSpec[],
) {
  vi.useFakeTimers({ toFake: ["Date"], now: AS_OF });
  const ctx = await createTestCaller(adminSession);
  try {
    const alex = await seedPerson(ctx.db, "Alex");
    const jobId = seedJob(ctx.db, alex, {
      annualSalary: "240000",
      payPeriod: "monthly",
      ...job,
    });
    const active = Object.fromEntries(
      rows.map((r) => [
        seedContributionAccount(ctx.db, {
          personId: alex,
          jobId,
          ...(r.actual
            ? { performanceAccountId: trackedAccount(ctx.db, alex, r.actual) }
            : {}),
          ...r.row,
        }),
        r.fields,
      ]),
    );
    const contributionProfileId = seedContributionProfile(ctx.db, {
      name: "This year",
      contributionActiveFields: { contributionAccounts: active },
    });
    const summary = await ctx.caller.contribution.computeSummary({
      contributionProfileId,
    });
    return Object.assign(summary.people[0]!, {
      jointAccountTypes: summary.jointAccountTypes,
    });
  } finally {
    ctx.cleanup();
  }
}

/** A $3,500-a-check 401(k) row, matched 50% up to 6% of pay. */
const perCheck401k: RowSpec = {
  row: {
    employerMatchType: "percent_of_contribution",
    employerMatchRate: "0.5",
    employerMaxMatchPct: "0.06",
  },
  fields: { contributionMethod: "fixed_per_period", contributionValue: "3500" },
};

const typeOf = (p: Awaited<ReturnType<typeof summaryFor>>, key: string) =>
  p.accountTypes.find((a) => a.categoryKey === key)!;

describe("the Contributions page's Projected view: this tax year's money", () => {
  it("a job starting Feb 1 puts in its 11 checks' money, held to the limit", async () => {
    const p = await summaryFor({ startDate: "2026-02-01" }, [perCheck401k]);
    const at = p.accountTypes[0]!;
    expect(at.employeeContrib).toBeCloseTo(24_500, 0);
    expect(at.views.projected.employeeContrib).toBeCloseTo(24_500, 0);
    expect(at.views.projected.fundingPct).toBeCloseTo(1, 3);
    expect(at.employerMatch).toBeCloseTo(600 * 11, 0);
    expect(p.checksThisYear).toBe(11);
    expect(p.totalCompensation).toBeCloseTo(220_000, 2);
    expect(p.totals.views.projected.compensation).toBeCloseTo(220_000, 2);
  });

  it("a job ending Jun 30 puts in its 6 checks' money, under the limit", async () => {
    const p = await summaryFor({ endDate: "2026-06-30" }, [perCheck401k]);
    const at = p.accountTypes[0]!;
    expect(at.employeeContrib).toBeCloseTo(21_000, 2);
    expect(at.views.projected.fundingPct).toBeLessThan(1);
    expect(at.views.projected.fundingPct).toBeCloseTo(21_000 / 24_500, 4);
    // The room left, as a share of this year's pay ($120,000), not a full year's.
    expect(at.views.projected.pctOfSalaryToMax).toBeCloseTo(
      (3_500 / 120_000) * 100,
      2,
    );
    expect(at.employerMatch).toBeCloseTo(3_600, 2);
    expect(p.checksThisYear).toBe(6);
    expect(p.totalCompensation).toBeCloseTo(120_000, 2);
    expect(p.totals.views.projected.retirementWithoutMatch).toBeCloseTo(
      21_000,
      2,
    );
  });

  it("a full-year job is unchanged: 12 checks", async () => {
    const p = await summaryFor({}, [perCheck401k]);
    const at = p.accountTypes[0]!;
    expect(at.employeeContrib).toBeCloseTo(24_500, 0);
    expect(at.employerMatch).toBeCloseTo(7_200, 2);
    expect(p.checksThisYear).toBe(12);
    expect(p.periodsPerYear).toBe(12);
    expect(p.totalCompensation).toBeCloseTo(240_000, 2);
  });

  it("a December bonus on a job ending Jun 30 is not paid: no bonus money, no bonus pay", async () => {
    const p = await summaryFor(
      {
        endDate: "2026-06-30",
        bonusPercent: "0.10",
        bonusMonth: 12,
        bonusDayOfMonth: 15,
      },
      [
        {
          row: {
            employerMatchType: "percent_of_contribution",
            employerMatchRate: "0.5",
            employerMaxMatchPct: "0.06",
          },
          fields: {
            contributionMethod: "percent_of_salary",
            contributionValue: "5",
            fromBonus: true,
          },
        },
      ],
    );
    const at = p.accountTypes[0]!;
    // 5% of six $20,000 checks; the $24,000 bonus check falls after the job ends.
    expect(at.bonusContrib).toBe(0);
    expect(at.employeeContrib).toBeCloseTo(6_000, 2);
    expect(at.employerMatch).toBeCloseTo(3_000, 2);
    expect(at.views.projected.fundingPct).toBeCloseTo(6_000 / 24_500, 4);
    expect(p.totalCompensation).toBeCloseTo(120_000, 2);
  });

  it("a job-linked monthly row on a job ending Jun 30 puts in its six months", async () => {
    const p = await summaryFor({ endDate: "2026-06-30" }, [
      {
        row: { accountType: "brokerage", parentCategory: "Portfolio" },
        fields: {
          contributionMethod: "fixed_monthly",
          contributionValue: "500",
        },
      },
    ]);
    expect(typeOf(p, "brokerage").employeeContrib).toBeCloseTo(3_000, 2);
  });

  it("a per-check row with no job of its own stays a whole year's", async () => {
    const p = await summaryFor({ endDate: "2026-06-30" }, [
      {
        row: { accountType: "ira", jobId: null, isPayrollDeducted: false },
        fields: {
          contributionMethod: "fixed_per_period",
          contributionValue: "500",
        },
      },
    ]);
    expect(typeOf(p, "ira").employeeContrib).toBeCloseTo(6_000, 2);
  });

  it("a flat HSA employer amount stays whole on a job ending Jun 30", async () => {
    const p = await summaryFor({ endDate: "2026-06-30" }, [
      {
        row: {
          accountType: "hsa",
          taxTreatment: "hsa",
          hsaCoverageType: "self_only",
          employerMatchType: "fixed_annual",
          employerMatchValue: "1000",
        },
        fields: {
          contributionMethod: "fixed_per_period",
          contributionValue: "100",
        },
      },
    ]);
    const hsa = typeOf(p, "hsa");
    expect(hsa.employeeContrib).toBeCloseTo(600, 2);
    expect(hsa.employerMatch).toBeCloseTo(1_000, 2);
  });

  it("a row the limit cuts cuts its bonus-check money by the same share", async () => {
    const p = await summaryFor(
      { bonusPercent: "0.10", bonusMonth: 12, bonusDayOfMonth: 15 },
      [
        {
          fields: {
            contributionMethod: "percent_of_salary",
            contributionValue: "12",
            fromBonus: true,
          },
        },
      ],
    );
    const at = p.accountTypes[0]!;
    // 12% of $240,000 and of the $24,000 bonus: $31,680, held to $24,500.
    expect(at.employeeContrib).toBeCloseTo(24_500, 0);
    expect(at.bonusContrib).toBeCloseTo((2_880 * 24_500) / 31_680, 0);
  });

  it("the Year-end estimate adds a job's monthly row only through the job's end month", async () => {
    const p = await summaryFor({ endDate: "2026-06-30" }, [
      {
        fields: {
          contributionMethod: "fixed_monthly",
          contributionValue: "500",
        },
        actual: "1000",
      },
    ]);
    const { projected, blended } = p.accountTypes[0]!.views;
    // Six months at $500; $1,000 in by March, $500 a month through June.
    expect(projected.employeeContrib).toBeCloseTo(3_000, 2);
    expect(blended.employeeContrib).toBeCloseTo(3_000, 2);
  });

  it("a household joint row stays a whole year's next to a part-year job", async () => {
    const p = await summaryFor({ endDate: "2026-06-30" }, [
      perCheck401k,
      {
        row: {
          accountType: "brokerage",
          parentCategory: "Portfolio",
          personId: null,
          jobId: null,
          ownership: "joint",
          isPayrollDeducted: false,
        },
        fields: {
          contributionMethod: "fixed_monthly",
          contributionValue: "200",
        },
      },
    ]);
    expect(p.jointAccountTypes[0]!.employeeContrib).toBeCloseTo(2_400, 2);
  });
});
