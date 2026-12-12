/* eslint-disable no-restricted-syntax -- test rows stand in for full contribution_accounts rows; only the fields the helpers read */
/**
 * "Also taken from bonus checks" (fromBonus) across every contribution path
 * — the summary, the display specs, the projection's spec builder and the
 * What-If overlay — with one rule (takesFromBonusCheck): a payroll account
 * set to be taken from bonus checks. Fictional household: $100,000 salary,
 * $20,000 bonus, a 6% 401(k) matched 100% up to 4% of pay.
 */
import "../../../helpers/setup-mocks";
import type { CapPassed } from "@/lib/pure/contributions/contribution-caps";
import { describe, it, expect } from "vitest";
import {
  applyContribActiveFields,
  type ContribRowWithActiveFields,
} from "@/server/services/contributions/profile";
import { buildContribAccounts } from "@/lib/pure/contributions/paycheck-accounts";
import { buildProfileContribData } from "@/lib/pure/contributions/profile-contrib-data";
import { buildContributionDisplaySpecs } from "@/lib/pure/contributions/display-specs";
import { aggregateContributionsByCategory } from "@/lib/pure/contributions/category-totals";
import type { AccountCategory } from "@/lib/config/account-types";

const SALARY = 100_000;
const BONUS = 20_000;

function k401(
  over: {
    fromBonus?: boolean;
    jobId?: number | null;
    isPayrollDeducted?: boolean | null;
  } = {},
) {
  return {
    id: 1,
    personId: 1,
    jobId: 1 as number | null,
    performanceAccountId: null,
    accountType: "401k" as AccountCategory,
    subType: null,
    label: null,
    parentCategory: "Retirement",
    contributionMethod: "percent_of_salary" as const,
    contributionValue: "6",
    taxTreatment: "pre_tax",
    employerMatchType: "percent_of_contribution" as const,
    employerMatchValue: "100",
    employerMaxMatchPct: "0.04",
    isPayrollDeducted: null as boolean | null,
    fromBonus: false as boolean | undefined,
    ownership: "individual" as "individual" | "joint",
    // As the IRS-limit cap pass leaves them (none over a limit here).
    capPassed: true as const,
    ...over,
  };
}
const jobs = [{ id: 1, personId: 1, payPeriod: "biweekly" }];
const pay = [
  { job: { id: 1, personId: 1 }, salary: SALARY, bonusGross: BONUS },
];

const summary = (row: ReturnType<typeof k401>) =>
  aggregateContributionsByCategory([row], jobs, pay, {});

describe("contribution summary (aggregateContributionsByCategory)", () => {
  it("taken from bonus checks: 6% of the bonus too, matched on salary + bonus", () => {
    const r = summary(k401({ fromBonus: true }));
    expect(r.contribByCategory["401k"].annual).toBeCloseTo(7_200, 2);
    expect(r.employerMatchByCategory["401k"]).toBeCloseTo(4_800, 2);
  });

  it("not taken: salary only, matched on salary", () => {
    const r = summary(k401({ fromBonus: false }));
    expect(r.contribByCategory["401k"].annual).toBeCloseTo(6_000, 2);
    expect(r.employerMatchByCategory["401k"]).toBeCloseTo(4_000, 2);
  });

  it("a payroll account with no job of its own uses the person's job", () => {
    const r = summary(
      k401({ fromBonus: true, jobId: null, isPayrollDeducted: true }),
    );
    expect(r.contribByCategory["401k"].annual).toBeCloseTo(7_200, 2);
    expect(r.employerMatchByCategory["401k"]).toBeCloseTo(4_800, 2);
  });

  it("an account not paid through payroll is never taken from a bonus check, set or not", () => {
    const r = summary(
      k401({ fromBonus: true, jobId: null, isPayrollDeducted: null }),
    );
    expect(r.contribByCategory["401k"].annual).toBeCloseTo(6_000, 2);
    expect(r.employerMatchByCategory["401k"]).toBeCloseTo(4_000, 2);
  });
});

describe("contribution lines (buildContributionDisplaySpecs)", () => {
  it("follows the same rule", () => {
    const people = [{ id: 1, name: "Alex" }];
    const on = buildContributionDisplaySpecs(
      [k401({ fromBonus: true })],
      people,
      jobs,
      pay,
      {},
    )[0]!;
    const off = buildContributionDisplaySpecs(
      [k401({ fromBonus: false })],
      people,
      jobs,
      pay,
      {},
    )[0]!;
    expect(on.baseAnnual).toBeCloseTo(7_200, 2);
    expect(on.matchAnnual).toBeCloseTo(4_800, 2);
    expect(off.baseAnnual).toBeCloseTo(6_000, 2);
    expect(off.matchAnnual).toBeCloseTo(4_000, 2);
  });
});

describe("projection specs (buildProfileContribData — profile switches use it too)", () => {
  const ctx = {
    perfCategoryMap: new Map<number, string>(),
    perfRetirementBehaviorMap: new Map<number, string>(),
    perfContributionScalingMap: new Map<number, string>(),
    personNameById: new Map([[1, "Alex"]]),
    accountBreakdownByCategory: {},
    limits: {},
  };
  const build = (fromBonus: boolean) =>
    buildProfileContribData(
      [
        {
          ...k401({ fromBonus }),
          performanceAccountId: null,
          targetAnnual: null,
          allocationPriority: 0,
          ownership: "individual",
        },
      ],
      jobs,
      [{ ...pay[0]!, totalComp: SALARY + BONUS }],
      ctx,
    );

  it("a profile that takes the 401(k) from bonus checks contributes on salary + bonus", () => {
    const on = build(true);
    const off = build(false);
    expect(on.baseYearContributions["401k"]).toBeCloseTo(7_200, 2);
    expect(off.baseYearContributions["401k"]).toBeCloseTo(6_000, 2);
    expect(on.baseYearEmployerMatch["401k"]).toBeCloseTo(4_800, 2);
    expect(off.baseYearEmployerMatch["401k"]).toBeCloseTo(4_000, 2);
    // The share of pay the rate applies to grows with salary in the engine.
    expect(on.contributionSpecs[0]!.salaryFraction).toBeCloseTo(1, 6);
    expect(off.contributionSpecs[0]!.salaryFraction).toBeCloseTo(
      SALARY / (SALARY + BONUS),
      6,
    );
  });

  it("a percent account with no job's pay this year keeps its spec, $0 now and flagged, for a later salary", () => {
    const data = buildProfileContribData(
      [
        {
          ...k401(),
          employerMatchType: "none" as const,
          performanceAccountId: null,
          targetAnnual: null,
          allocationPriority: 0,
          ownership: "individual",
        },
      ],
      // The job has no Salary Profile entry: no pay schedule, no salary.
      [{ id: 1, personId: 1, payPeriod: undefined }],
      [{ job: { id: 1, personId: 1 }, salary: 0, bonusGross: 0, totalComp: 0 }],
      ctx,
    );
    expect(data.baseYearContributions["401k"]).toBe(0);
    expect(data.incompleteAccountIds).toEqual([1]);
    // Kept: a later salary (a salary-only profile switch) pays it.
    expect(data.contributionSpecs).toMatchObject([
      { contributionAccountId: 1, method: "percent_of_salary", value: 0.06 },
    ]);
  });

  it("a joint per-check account counts on the household's one schedule; with two schedules, or as a percent, it's dropped, flagged", () => {
    const joint = {
      ...k401(),
      id: 2,
      personId: null,
      jobId: null,
      accountType: "brokerage" as AccountCategory,
      contributionMethod: "fixed_per_period" as const,
      contributionValue: "100",
      taxTreatment: "after_tax",
      employerMatchType: "none" as const,
      performanceAccountId: null,
      targetAnnual: null,
      allocationPriority: 0,
      ownership: "joint" as const,
    };
    const run = (activeJobs: typeof jobs) =>
      buildProfileContribData(
        [joint],
        activeJobs,
        [{ ...pay[0]!, totalComp: SALARY }],
        ctx,
      );
    expect(run(jobs).baseYearContributions.brokerage).toBeCloseTo(2_600, 2);
    const mixed = run([...jobs, { id: 2, personId: 2, payPeriod: "monthly" }]);
    expect(mixed.contributionSpecs).toHaveLength(0);
    expect(mixed.incompleteAccountIds).toEqual([2]);
    const percent = buildProfileContribData(
      [
        {
          ...joint,
          contributionMethod: "percent_of_salary",
          contributionValue: "6",
        },
      ],
      jobs,
      [{ ...pay[0]!, totalComp: SALARY }],
      ctx,
    );
    expect(percent.contributionSpecs).toHaveLength(0);
    expect(percent.incompleteAccountIds).toEqual([2]);
  });
});

describe("What-If overlay (applyContribActiveFields)", () => {
  const resolved = applyContribActiveFields(
    [k401() as unknown as Parameters<typeof applyContribActiveFields>[0][0]],
    {
      "1": {
        contributionValue: "6",
        contributionMethod: "percent_of_salary" as const,
        fromBonus: true,
      },
    },
  ) as ContribRowWithActiveFields[];

  it("a sandbox edit that doesn't touch it keeps the profile's election", () => {
    const [row] = applyContribActiveFields(
      resolved,
      { "1": { contributionValue: "8" } },
      true,
    );
    expect(row!.fromBonus).toBe(true);
    expect(row!.contributionValue).toBe("8");
  });

  it("a sandbox edit can turn it off", () => {
    const [row] = applyContribActiveFields(
      resolved,
      { "1": { fromBonus: false } },
      true,
    );
    expect(row!.fromBonus).toBe(false);
  });
});

describe("employer match — each account's own election", () => {
  // A 10% 401(k) matched 100% up to 6% (not taken from the bonus) and an
  // HSA that is. The HSA's election must not move the 401(k)'s match.
  const k = {
    ...k401({ fromBonus: false }),
    contributionValue: "10",
    employerMaxMatchPct: "0.06",
  };
  const hsa = {
    ...k401({ fromBonus: true }),
    id: 2,
    accountType: "hsa" as AccountCategory,
    parentCategory: "Portfolio",
    contributionValue: "2",
    employerMatchType: "none" as const,
    employerMatchValue: null,
    employerMaxMatchPct: null,
  };

  it("summary: the 401(k) match stays on salary alone", () => {
    const alone = aggregateContributionsByCategory([k], jobs, pay, {});
    const both = aggregateContributionsByCategory([k, hsa], jobs, pay, {});
    expect(alone.employerMatchByCategory["401k"]).toBeCloseTo(6_000, 2);
    expect(both.employerMatchByCategory["401k"]).toBeCloseTo(6_000, 2);
  });

  it("paycheck accounts: the same", () => {
    const limits = { hsa_individual_limit: 4_300, hsa_family_limit: 8_550 };
    const accounts = buildContribAccounts(
      [
        k as unknown as ContribRowWithActiveFields & CapPassed,
        hsa as unknown as ContribRowWithActiveFields & CapPassed,
      ],
      [],
      SALARY,
      { periodsPerYear: 26, salaryDivisor: 26 },
      { limits, ageAtYearEnd: 40 },
      BONUS,
    );
    expect(accounts[0]!.employerMatch).toBeCloseTo(6_000, 2);
    expect(accounts[0]!.employerMatchOnBonus).toBe(0);
  });
});

describe("What-If overlay — an entry that only turns an account off", () => {
  it("removes the account from the sandbox", () => {
    const resolved = applyContribActiveFields(
      [k401() as unknown as Parameters<typeof applyContribActiveFields>[0][0]],
      {
        "1": {
          contributionValue: "6",
          contributionMethod: "percent_of_salary" as const,
        },
      },
    );
    expect(
      applyContribActiveFields(resolved, { "1": { isActive: false } }, true),
    ).toEqual([]);
  });
});
