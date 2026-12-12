/**
 * A profile's rows capped at each year's ages (capAgeSteps), and the engine's
 * switch built from one step (profileSwitchFrom). Invented figures.
 */
import "../../../../routers/setup-mocks";
import { describe, it, expect } from "vitest";
import {
  capAgeSteps,
  profileSwitchFrom,
} from "@/server/services/projection/engine-payload/profile-switches";
import { FALLBACK_CONTRIBUTION_RATE } from "@/lib/constants";

const limits = {
  "401k_employee_limit": 20000,
  "401k_catchup_limit": 7000,
  "401k_super_catchup_limit": 10000,
};
const jobs = [{ id: 10, personId: 1, payPeriod: "biweekly" }];
const jobSalaries = [
  { job: { id: 10, personId: 1 }, salary: 200000, totalComp: 200000 },
];
// 15% of $200,000 is past the $20,000 limit, so every year is capped.
const rows = [
  {
    id: 1,
    personId: 1,
    jobId: 10,
    performanceAccountId: null,
    accountType: "401k" as const,
    subType: null,
    label: null,
    parentCategory: "Retirement",
    contributionMethod: "percent_of_salary" as const,
    contributionValue: "15",
    taxTreatment: "pre_tax",
    employerMatchType: null,
    employerMatchValue: null,
    employerMaxMatchPct: null,
    isPayrollDeducted: true,
    fromBonus: false,
    allocationPriority: 0,
    ownership: "individual" as const,
  },
];
// Alex turns 50 in 2035: the catch-up caps the row differently from then.
const ctx = {
  activeJobs: jobs,
  jobSalaries,
  people: [{ id: 1, birthYear: 1985 }],
  limits,
  filingStatus: "MFJ",
  taxYear: 2030,
};
const profileContribCtx = {
  perfCategoryMap: new Map<number, string>(),
  perfRetirementBehaviorMap: new Map<number, string>(),
  perfContributionScalingMap: new Map<number, string>(),
  personNameById: new Map([[1, "Alex"]]),
  limits,
};

describe("capAgeSteps", () => {
  it("steps at the first year, then at each year the ages cap differently", () => {
    const steps = capAgeSteps(rows, ctx, 2030, 2036);
    expect(steps.map((s) => s.year)).toEqual([2030, 2035]);
  });

  it("always holds the first year, even past the last year", () => {
    expect(capAgeSteps(rows, ctx, 2030, 2029).map((s) => s.year)).toEqual([
      2030,
    ]);
  });
});

describe("profileSwitchFrom", () => {
  const [first] = capAgeSteps(rows, ctx, 2030, 2030);

  it("switches from its year at the capped rows' rate of pay", () => {
    const sw = profileSwitchFrom(
      2031,
      first!.capped,
      { activeJobs: jobs, jobSalaries },
      profileContribCtx,
    );
    expect(sw.year).toBe(2031);
    expect(sw.contributionSpecs).toHaveLength(1);
    expect(sw.contributionRate).toBeGreaterThan(0);
    expect(sw.retirementOnly).toBeDefined();
  });

  it("an intentionally empty profile saves at 0", () => {
    const sw = profileSwitchFrom(
      2031,
      [],
      { activeJobs: jobs, jobSalaries },
      profileContribCtx,
    );
    expect(sw.contributionRate).toBe(0);
  });

  it("no pay at all reads the fallback rate", () => {
    const sw = profileSwitchFrom(
      2031,
      first!.capped,
      { activeJobs: jobs, jobSalaries: [] },
      profileContribCtx,
    );
    expect(sw.contributionRate).toBe(FALLBACK_CONTRIBUTION_RATE);
  });
});
