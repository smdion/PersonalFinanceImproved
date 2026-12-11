/** Each row's money over the checks the cap pass counts, after its cut (rowYearMoney). Invented
 *  household: a monthly $120,000 job with a $12,000 bonus, paying half its year's checks. */
import { describe, it, expect } from "vitest";
import type { ContributionRow } from "@/lib/pure/contributions/contribution-rows";
import { rowAmountsOverChecks } from "@/lib/pure/contributions/this-year-amounts";
import { rowYearMoney } from "@/lib/pure/contributions/year-money";

const row = (over: Partial<ContributionRow> & { id: number }) =>
  ({
    personId: 1,
    jobId: 1,
    performanceAccountId: null,
    accountType: "401k",
    subType: null,
    label: null,
    parentCategory: "Retirement",
    contributionMethod: "percent_of_salary",
    contributionValue: 10,
    taxTreatment: "pre_tax",
    employerMatchType: "none",
    employerMatchValue: null,
    employerMaxMatchPct: null,
    isPayrollDeducted: true,
    fromBonus: false,
    ownership: "individual",
    ...over,
  }) satisfies ContributionRow;

const rows = [
  // 10% of pay and of the bonus check, matched 50% up to 6% of pay.
  row({
    id: 1,
    fromBonus: true,
    employerMatchType: "percent_of_contribution",
    employerMatchRate: "0.5",
    employerMaxMatchPct: "0.06",
  }),
  // No job of its own: a whole year's.
  row({
    id: 2,
    jobId: null,
    accountType: "ira",
    contributionMethod: "fixed_annual",
    contributionValue: 3_000,
    isPayrollDeducted: false,
  }),
  // A flat $1,000 employer amount on $100 a check.
  row({
    id: 3,
    accountType: "hsa",
    taxTreatment: "hsa",
    contributionMethod: "fixed_per_period",
    contributionValue: 100,
    employerMatchType: "fixed_annual",
    employerMatchValue: "1000",
  }),
];
const ctx = {
  activeJobs: [{ id: 1, personId: 1, payPeriod: "monthly" }],
  jobSalaries: [
    {
      job: { id: 1, personId: 1 },
      salary: 120_000,
      bonusGross: 12_000,
      share: 0.5,
    },
  ],
  limits: {},
};
const money = (factorOf: (id: number) => number) =>
  rowYearMoney(
    rows,
    rowAmountsOverChecks(rows, ctx.activeJobs, ctx.jobSalaries),
    ctx,
    factorOf,
  );

describe("rowYearMoney: the cap pass's money this year", () => {
  it("a job's row puts in its checks' money and its bonus check whole", () => {
    const m = money(() => 1).get(1)!;
    expect(m.employee).toBeCloseTo(7_200, 2);
    expect(m.bonus).toBeCloseTo(1_200, 2);
    // 50% of the deferral, up to 6% of the $72,000 it was paid from.
    expect(m.match).toBeCloseTo(2_160, 2);
    expect(m.matchOnBonus).toBeCloseTo(360, 2);
    expect(m.matchAvailable).toBeCloseTo(2_160, 2);
  });

  it("a cut takes the same share of the bonus-check money, and the match follows it", () => {
    const m = money((id) => (id === 1 ? 0.5 : 1)).get(1)!;
    expect(m.employee).toBeCloseTo(3_600, 2);
    expect(m.bonus).toBeCloseTo(600, 2);
    expect(m.match).toBeCloseTo(1_800, 2);
    expect(m.matchOnBonus).toBeCloseTo(300, 2);
    expect(m.matchAvailable).toBeCloseTo(2_160, 2);
  });

  it("a row with no job stays whole, and a flat employer amount isn't prorated", () => {
    const m = money(() => 1);
    expect(m.get(2)!.employee).toBeCloseTo(3_000, 2);
    expect(m.get(3)!.employee).toBeCloseTo(600, 2);
    expect(m.get(3)!.match).toBeCloseTo(1_000, 2);
  });
});
