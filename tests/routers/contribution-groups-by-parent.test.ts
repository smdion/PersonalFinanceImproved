/**
 * A contribution group holds one parent category's money: rows that share a
 * label under Retirement and Portfolio are two groups, each totalled under its
 * own parent. A type's IRS limit and its room stay the person's, once.
 */
import "./setup-mocks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createTestCallerFor,
  seedContributionAccount,
  seedContributionProfile,
  seedJob,
  seedPerformanceAccount,
  seedPerson,
} from "./setup";
import { recommendationsFromCaps } from "@/lib/pure/advice/recommendations-caps";
import { contributionRouter } from "@/server/routers/contribution";

const createTestCaller = createTestCallerFor({
  contribution: contributionRouter,
});

vi.mock("@/lib/budget-api", () => ({
  getActiveBudgetApi: vi.fn().mockResolvedValue("none"),
  cacheGet: vi.fn().mockResolvedValue(null),
  getClientForService: vi.fn().mockResolvedValue(null),
}));

type Caller = Awaited<ReturnType<typeof createTestCaller>>;
type Account = Parameters<typeof seedContributionAccount>[1];
let households = 0;

/** A person with a $120,000 job and the given accounts, each at `percent` of pay. */
async function household(
  t: Caller,
  accounts: (Account & { percent: number })[],
) {
  const name = `Two Parents ${++households}`;
  const personId = await seedPerson(t.db, name, "1990-01-01");
  const jobId = seedJob(t.db, personId, { annualSalary: "120000" });
  const entries: Record<string, Record<string, string>> = {};
  for (const { percent, ...account } of accounts) {
    const id = seedContributionAccount(t.db, { personId, jobId, ...account });
    entries[String(id)] = {
      contributionValue: String(percent),
      contributionMethod: "percent_of_salary",
    };
  }
  const contributionProfileId = seedContributionProfile(t.db, {
    name,
    contributionActiveFields: { contributionAccounts: entries },
  });
  const summary = await t.caller.contribution.computeSummary({
    contributionProfileId,
  });
  const person = summary.people.find((p) => p.person.id === personId)!;
  const group = (label: string, parentCategory: string) =>
    person.accountTypes.find(
      (a) => a.accountType === label && a.parentCategory === parentCategory,
    );
  return { person, group };
}

describe("contribution groups by parent category", () => {
  let t: Caller;
  beforeAll(async () => {
    t = await createTestCaller();
  });
  afterAll(() => t.cleanup());

  it("one type under both parents is two groups, sharing the type's limit and room", async () => {
    const { person, group } = await household(t, [
      { accountType: "401k", parentCategory: "Retirement", percent: 10 },
      { accountType: "401k", parentCategory: "Portfolio", percent: 5 },
    ]);
    const retirement = group("401k", "Retirement")!;
    const portfolio = group("401k", "Portfolio")!;
    expect(retirement.employeeContrib).toBe(12000);
    expect(portfolio.employeeContrib).toBe(6000);
    expect(retirement.groupKey).not.toBe(portfolio.groupKey);
    // The limit and its room are the person's 401k's: $24,500 less $18,000.
    for (const g of [retirement, portfolio]) {
      expect(g.limit).toBe(24500);
      expect(g.views.projected.fundingMissing).toBe(6500);
      expect(g.views.projected.fundingPct).toBeCloseTo(18000 / 24500, 6);
      expect(g.views.projected.pctOfSalaryToMax).toBeCloseTo(
        (6500 / 120000) * 100,
        2,
      );
    }
    const totals = person.totals.views.projected;
    expect(totals.retirementWithoutMatch).toBe(12000);
    expect(totals.portfolioWithoutMatch).toBe(6000);
  });

  it("a capped type under both parents names its cap once in the recommendations", async () => {
    const { person, group } = await household(t, [
      { accountType: "401k", parentCategory: "Retirement", percent: 15 },
      { accountType: "401k", parentCategory: "Portfolio", percent: 10 },
    ]);
    const retirement = group("401k", "Retirement")!;
    const portfolio = group("401k", "Portfolio")!;
    // $30,000 configured against the $24,500 limit: the type's cap facts, on each card.
    expect(retirement.overBy).toBeGreaterThan(0);
    expect(portfolio.overBy).toBe(retirement.overBy);
    expect(portfolio.capMessages).toEqual(retirement.capMessages);
    const recs = recommendationsFromCaps(
      [
        {
          personId: person.person.id,
          personName: person.person.name,
          accountTypes: person.accountTypes,
        },
      ],
      2026,
    );
    expect(recs).toHaveLength(1);
    expect(recs[0]!.title).toBe(
      `${person.person.name}: 401k contributions over the IRS limit`,
    );
    expect(recs[0]!.action.split(retirement.capMessages[0]!)).toHaveLength(2);
  });

  it("a brokerage label under both parents is two groups, each under its own parent", async () => {
    const { person, group } = await household(t, [
      {
        accountType: "brokerage",
        parentCategory: "Retirement",
        taxTreatment: "after_tax",
        label: "Kids",
        percent: 2,
      },
      {
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        label: "Kids",
        percent: 3,
      },
    ]);
    expect(group("Kids Brokerage", "Retirement")!.employeeContrib).toBe(2400);
    expect(group("Kids Brokerage", "Portfolio")!.employeeContrib).toBe(3600);
    const totals = person.totals.views.projected;
    expect(totals.retirementWithoutMatch).toBe(2400);
    expect(totals.portfolioWithoutMatch).toBe(3600);
  });

  it("two linked accounts whose names strip to one name stay apart by parent", async () => {
    const linked = (institution: string, parentCategory: string) =>
      seedPerformanceAccount(t.db, {
        institution,
        accountType: "brokerage",
        parentCategory,
        displayName: `Long Term Brokerage (${institution})`,
      });
    const { person, group } = await household(t, [
      {
        accountType: "brokerage",
        parentCategory: "Retirement",
        taxTreatment: "after_tax",
        performanceAccountId: linked("Vanguard", "Retirement"),
        percent: 5,
      },
      {
        accountType: "brokerage",
        parentCategory: "Portfolio",
        taxTreatment: "after_tax",
        performanceAccountId: linked("Fidelity", "Portfolio"),
        percent: 10,
      },
    ]);
    expect(group("Long Term Brokerage", "Retirement")!.employeeContrib).toBe(
      6000,
    );
    expect(group("Long Term Brokerage", "Portfolio")!.employeeContrib).toBe(
      12000,
    );
    const totals = person.totals.views.projected;
    expect(totals.retirementWithoutMatch).toBe(6000);
    expect(totals.portfolioWithoutMatch).toBe(12000);
  });
});
