/**
 * A payroll fixed_monthly / fixed_annual account taken from the bonus check
 * needs the job's real pay-period count to know its per-paycheck amount.
 * A schedule of 0 for those methods would make the bonus share regular / 0 =
 * Infinity, and the cap pass would zero the account.
 */
import type { ContributionMethod } from "@/lib/config/enum-values";
import { describe, it, expect } from "vitest";
import {
  annualContributionWithBonus,
  type ContributionRow,
} from "@/lib/pure/contributions/contribution-rows";
import {
  isJointPayrollRow,
  isJointPercentRow,
  noPayThisYear,
  payrollElection,
  rowPaySchedule,
} from "@/lib/pure/contributions/row-pay";
import { isPaidThroughPayroll } from "@/lib/pure/paycheck/bonus";
import { contributionRowAmounts } from "@/lib/pure/contributions/row-amounts";

const hsa = (method: ContributionMethod, value: number): ContributionRow => ({
  id: 1,
  personId: 1,
  jobId: 1,
  performanceAccountId: null,
  accountType: "hsa",
  subType: null,
  label: null,
  parentCategory: "Retirement",
  contributionMethod: method,
  contributionValue: value,
  taxTreatment: "tax_free",
  employerMatchType: "none" as const,
  employerMatchValue: null,
  employerMaxMatchPct: null,
  isPayrollDeducted: true,
  fromBonus: true,
  ownership: "individual",
});

const jobs = [{ id: 1, personId: 1, payPeriod: "biweekly" }];
const pay = [
  {
    job: { id: 1, personId: 1 },
    salary: 100_000,
    bonusGross: 10_000,
  },
];

describe("fixed-monthly / fixed-annual accounts taken from the bonus check", () => {
  it("resolves the job's real pay periods for every method", () => {
    const row = hsa("fixed_monthly", 100);
    expect(rowPaySchedule(row, jobs).periodsPerYear).toBe(26);
    expect(rowPaySchedule(row, jobs).incomplete).toBe(false);
  });

  it("a $100/month HSA gives a finite annual: 12 months plus one paycheck's share", () => {
    const { annualById } = contributionRowAmounts(
      [hsa("fixed_monthly", 100)],
      jobs,
      pay,
    );
    const annual = annualById.get(1)!;
    expect(Number.isFinite(annual)).toBe(true);
    expect(annual).toBeCloseTo(1200 + 1200 / 26, 2);
  });

  it("a fixed-annual account likewise takes one paycheck's share from the bonus", () => {
    const { annualById } = contributionRowAmounts(
      [hsa("fixed_annual", 1200)],
      jobs,
      pay,
    );
    expect(annualById.get(1)!).toBeCloseTo(1200 + 1200 / 26, 2);
  });

  it("never divides by zero when no pay period is known", () => {
    const annual = annualContributionWithBonus(
      {
        contributionMethod: "fixed_monthly" as const,
        contributionValue: 100,
        jobId: 1,
        ownership: "individual" as const,
        fromBonus: true,
      },
      { salary: 100_000, bonusGross: 10_000 },
      0,
    );
    expect(annual).toBe(1200);
  });
});

// ---------------------------------------------------------------------------
// annualContributionWithBonus — the one yearly amount (the paycheck's way)
// ---------------------------------------------------------------------------

describe("annualContributionWithBonus", () => {
  const pct = (
    value: number,
    jobId: number | null = 1,
    fromBonus: boolean | undefined = true,
  ) => ({
    contributionMethod: "percent_of_salary" as const,
    contributionValue: value,
    jobId,
    ownership: "individual" as const,
    fromBonus,
  });

  it("takes the rate of the base salary when the bonus check carries nothing", () => {
    expect(annualContributionWithBonus(pct(10), { salary: 100_000 }, 26)).toBe(
      10_000,
    );
  });

  it("adds the rate of the bonus once when the account is taken from bonus checks", () => {
    // The bonus is never also part of the salary, so it can't be counted twice.
    expect(
      annualContributionWithBonus(
        pct(10),
        { salary: 100_000, bonusGross: 12_000 },
        26,
      ),
    ).toBe(11_200);
  });

  it("takes a fixed per-paycheck amount once more from the bonus check", () => {
    expect(
      annualContributionWithBonus(
        {
          contributionMethod: "fixed_per_period" as const,
          contributionValue: 200,
          jobId: 1,
          ownership: "individual" as const,
          fromBonus: true,
        },
        { salary: 100_000, bonusGross: 12_000 },
        26,
      ),
    ).toBe(200 * 27);
  });

  it("takes nothing from the bonus unless the account is set to (fromBonus)", () => {
    for (const fromBonus of [false, undefined]) {
      expect(
        annualContributionWithBonus(
          { ...pct(10), fromBonus },
          { salary: 100_000, bonusGross: 12_000 },
          26,
        ),
      ).toBe(10_000);
    }
  });

  it("takes nothing from the bonus for an account not paid through payroll", () => {
    expect(
      annualContributionWithBonus(
        pct(10, null),
        { salary: 100_000, bonusGross: 12_000 },
        26,
      ),
    ).toBe(10_000);
  });
});

describe("rowPaySchedule: the one schedule a row's per-check amount runs on", () => {
  const perCheck = (
    over: Partial<Parameters<typeof rowPaySchedule>[0]>,
  ): Parameters<typeof rowPaySchedule>[0] => ({
    contributionMethod: "fixed_per_period",
    jobId: null,
    personId: 1,
    ownership: "individual",
    employerMatchType: "none",
    ...over,
  });
  const twoJobs = [
    { id: 1, personId: 1, payPeriod: "biweekly" },
    { id: 2, personId: 2, payPeriod: "monthly" },
  ];

  it("a row's own job, else its person's first job", () => {
    expect(rowPaySchedule(perCheck({ jobId: 2 }), twoJobs)).toMatchObject({
      periodsPerYear: 12,
      incomplete: false,
      job: twoJobs[1],
    });
    expect(rowPaySchedule(perCheck({}), twoJobs)).toMatchObject({
      periodsPerYear: 26,
      job: twoJobs[0],
    });
  });

  it("a household joint row: the one schedule every active job pays on, else $0 flagged", () => {
    const joint = perCheck({ ownership: "joint", personId: null });
    expect(rowPaySchedule(joint, twoJobs)).toEqual({
      periodsPerYear: 0,
      incomplete: true,
      noPay: false,
      job: undefined,
    });
    expect(rowPaySchedule(joint, [twoJobs[0]!])).toMatchObject({
      periodsPerYear: 26,
      incomplete: false,
    });
    expect(rowPaySchedule(joint, []).incomplete).toBe(true);
  });

  it("a joint row tied to a job reads that job's schedule", () => {
    expect(
      rowPaySchedule(perCheck({ ownership: "joint", jobId: 2 }), twoJobs)
        .periodsPerYear,
    ).toBe(12);
  });

  it("a household joint percent is incomplete: it has no pay of its own", () => {
    const jointPercent = perCheck({
      ownership: "joint",
      personId: null,
      contributionMethod: "percent_of_salary",
    });
    expect(rowPaySchedule(jointPercent, twoJobs).incomplete).toBe(true);
    expect(
      rowPaySchedule({ ...jointPercent, jobId: 1 }, twoJobs).incomplete,
    ).toBe(false);
  });

  it("an individual monthly or yearly dollar row needs no pay schedule", () => {
    expect(
      rowPaySchedule(perCheck({ contributionMethod: "fixed_monthly" }), [])
        .incomplete,
    ).toBe(false);
  });

  it("a person's percent row with no job's pay has no pay this year, never $0 as if set", () => {
    const percent = perCheck({ contributionMethod: "percent_of_salary" });
    // No current job for the person: no pay this year, still computable.
    expect(rowPaySchedule({ ...percent, personId: 2 }, [twoJobs[0]!])).toEqual({
      periodsPerYear: 0,
      incomplete: false,
      noPay: true,
      job: undefined,
    });
    expect(noPayThisYear(rowPaySchedule(percent, []))).toBe(true);
    // A job with no Salary Profile entry has no pay schedule, and no salary.
    const noEntry = [{ id: 1, personId: 1, payPeriod: undefined }];
    expect(rowPaySchedule(percent, noEntry).noPay).toBe(true);
    // A profile entry that omits the method reads as a percent.
    expect(
      rowPaySchedule(perCheck({ contributionMethod: null }), []).noPay,
    ).toBe(true);
    // Its job's pay, a dollar row, or a joint percent (incomplete): not noPay.
    expect(noPayThisYear(rowPaySchedule(percent, twoJobs))).toBe(false);
    expect(
      rowPaySchedule(perCheck({ contributionMethod: "fixed_monthly" }), [])
        .noPay,
    ).toBe(false);
    const jointPercent = {
      ...percent,
      ownership: "joint" as const,
      personId: null,
    };
    expect(rowPaySchedule(jointPercent, []).noPay).toBe(false);
  });
});

describe("isJointPayrollRow: a joint account with no job has no paycheck", () => {
  it("set to Payroll Deduction; never unset, with a job or for a person", () => {
    const joint = { ownership: "joint" as const, jobId: null };
    expect(isJointPayrollRow({ ...joint, isPayrollDeducted: true })).toBe(true);
    expect(isJointPayrollRow({ ...joint, isPayrollDeducted: null })).toBe(
      false,
    );
    expect(isJointPayrollRow({ ...joint, isPayrollDeducted: false })).toBe(
      false,
    );
    expect(
      isJointPayrollRow({ ...joint, jobId: 1, isPayrollDeducted: true }),
    ).toBe(false);
    expect(
      isJointPayrollRow({
        ...joint,
        ownership: "individual",
        isPayrollDeducted: true,
      }),
    ).toBe(false);
  });

  it("a stored one keeps its election, and its money reads as outside payroll", () => {
    const stored = {
      ownership: "joint" as const,
      jobId: null,
      isPayrollDeducted: true,
    };
    expect(payrollElection(stored)).toBe(true);
    expect(isPaidThroughPayroll(stored)).toBe(false);
    expect(isPaidThroughPayroll({ ...stored, jobId: 1 })).toBe(true);
    expect(isPaidThroughPayroll({ ...stored, ownership: "individual" })).toBe(
      true,
    );
  });
});

describe("isJointPercentRow: a joint account with no job takes no percent", () => {
  const joint = {
    ownership: "joint" as const,
    jobId: null,
    contributionMethod: "fixed_monthly" as const,
    employerMatchType: "none",
  };
  it("a percent of salary or a percent-of-contribution match; never with a job or a person", () => {
    expect(isJointPercentRow(joint)).toBe(false);
    expect(
      isJointPercentRow({ ...joint, contributionMethod: "percent_of_salary" }),
    ).toBe(true);
    expect(
      isJointPercentRow({
        ...joint,
        employerMatchType: "percent_of_contribution",
      }),
    ).toBe(true);
    expect(
      isJointPercentRow({
        ...joint,
        jobId: 1,
        employerMatchType: "percent_of_contribution",
      }),
    ).toBe(false);
    expect(
      isJointPercentRow({
        ...joint,
        ownership: "individual",
        contributionMethod: "percent_of_salary",
      }),
    ).toBe(false);
  });

  it("a stored joint dollar amount with a percent match reads $0, incomplete", () => {
    const row = {
      ...joint,
      personId: null,
      employerMatchType: "percent_of_contribution" as const,
    };
    expect(
      rowPaySchedule(row, [{ id: 1, personId: 1, payPeriod: "biweekly" }])
        .incomplete,
    ).toBe(true);
  });
});
