/**
 * Portfolio contributions that continue after retirement land on each
 * spec's own part (`state.specToAccount`, the accumulation phase's join),
 * so two people's identically-named accounts ("Long Term Brokerage") each
 * take their own person's contribution.
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  ProjectionInput,
  ContributionSpec,
} from "@/lib/pure/engine/types";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { capsFromBaseLimits, withCapsAge } from "../../helpers/irs-limit-caps";
import { shippedTaxTables } from "../../helpers/tax-data";
import {
  makeAccumulationDefaults,
  paysInto,
} from "../fixtures/engine-fixtures";
import { onePerson } from "../../fixtures/engine-people";
import {
  engineInput,
  withAccountId,
  type FixtureInput,
} from "../fixtures/engine-input";

const AS_OF = new Date("2025-03-07");

function makeInput(samAccount?: ContributionSpec["account"]): ProjectionInput {
  const individualAccounts: IndividualAccountInput[] = [
    {
      name: "401k",
      category: "401k",
      taxType: "preTax",
      startingBalance: 900000,
      ownerName: "Alex",
      ownerPersonId: 1,
      parentCategory: "Retirement",
    },
    {
      name: "401k",
      category: "401k",
      taxType: "taxFree",
      startingBalance: 100000,
      ownerName: "Alex",
      ownerPersonId: 1,
      parentCategory: "Retirement",
    },
    {
      name: "HSA",
      category: "hsa",
      taxType: "hsa",
      startingBalance: 30000,
      ownerName: "Alex",
      ownerPersonId: 1,
      parentCategory: "Retirement",
    },
    {
      name: "Long Term Brokerage",
      category: "brokerage",
      taxType: "afterTax",
      startingBalance: 200000,
      ownerName: "Alex",
      ownerPersonId: 1,
      parentCategory: "Portfolio",
    },
    {
      name: "Long Term Brokerage", // deliberately identical name, different owner
      category: "brokerage",
      taxType: "afterTax",
      startingBalance: 150000,
      ownerName: "Sam",
      ownerPersonId: 2,
      parentCategory: "Portfolio",
    },
  ];

  const contributionSpecs: ContributionSpec[] = [
    {
      category: "brokerage",
      name: "Long Term Brokerage",
      method: "fixed_monthly",
      value: 500, // $500/mo -> $6,000/yr
      salaryFraction: 1,
      baseAnnual: 6000,
      taxTreatment: "after_tax",
      allocationPriority: 0,
      personId: 1,
      ownerName: "Alex",
      contributionAccountId: 1,
      account: paysInto(withAccountId(individualAccounts[3]!)),
      parentCategory: "Portfolio",
      retirementBehavior: "continues_after_retirement",
    },
    {
      category: "brokerage",
      name: "Long Term Brokerage",
      method: "fixed_monthly",
      value: 300, // $300/mo -> $3,600/yr, deliberately DIFFERENT from Alex's
      salaryFraction: 1,
      baseAnnual: 3600,
      taxTreatment: "after_tax",
      allocationPriority: 0,
      personId: 2,
      ownerName: "Sam",
      contributionAccountId: 2,
      account: samAccount ?? paysInto(withAccountId(individualAccounts[4]!)),
      parentCategory: "Portfolio",
      retirementBehavior: "continues_after_retirement",
    },
  ];

  return engineInput(
    withCapsAge<FixtureInput>({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.2,
        accountSplits: {
          "401k": 0.7,
          "403b": 0,
          hsa: 0.05,
          ira: 0.05,
          brokerage: 0.2,
        },
        taxSplits: { "401k": 0.9, ira: 1.0 },
      }),
      decumulationDefaults: {
        withdrawalRate: 0.04,
        withdrawalRoutingMode: "waterfall",
        withdrawalOrder: ["401k", "403b", "ira", "brokerage", "hsa"],
        withdrawalSplits: {
          "401k": 0.35,
          "403b": 0,
          ira: 0.25,
          brokerage: 0.3,
          hsa: 0.1,
        },
        withdrawalTaxPreference: { "401k": "traditional", ira: "traditional" },
        distributionTaxRates: {
          rothBracketOverlay: true,
          ...shippedTaxTables(),
          traditionalFallbackRate: 0.22,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
        },
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 65,
      // Alex and Sam, both 65.
      people: [
        ...onePerson(AS_OF.getFullYear() - 65),
        ...onePerson(AS_OF.getFullYear() - 65, 2),
      ],
      retirementYear: AS_OF.getFullYear(), // retire immediately -> decumulation from year 0
      projectionEndYear: AS_OF.getFullYear() + 5,
      currentSalary: 0,
      salaryGrowthRate: 0.03,
      salaryCap: null,
      salaryOverrides: [],
      budgetOverrides: [],
      irsLimitCaps: capsFromBaseLimits({
        baseLimits: {
          "401k": 23500,
          "403b": 23500,
          hsa: 4300,
          ira: 7000,
          brokerage: 0,
        },
        catchupLimits: {
          "401k": 7500,
          ira: 1000,
          hsa: 1000,
          "401k_super": 11250,
        },
        currentAge: 65,
      }),
      limitGrowthRate: 0.02,

      employerMatchRateByCategory: {
        "401k": 0.03,
        "403b": 0,
        hsa: 0,
        ira: 0,
        brokerage: 0,
      },
      startingBalances: {
        preTax: 900000,
        taxFree: 100000,
        afterTax: 350000, // 200k + 150k, matching the two individual accounts
        afterTaxBasis: 300000,
        hsa: 30000,
      },
      startingAccountBalances: {
        "401k": {
          structure: "roth_traditional",
          traditional: 900000,
          roth: 100000,
        },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 30000 },
        ira: { structure: "roth_traditional", traditional: 0, roth: 0 },
        brokerage: {
          structure: "basis_tracking",
          balance: 350000,
          basis: 300000,
        },
      },
      annualExpenses: 60000,
      decumulationAnnualExpenses: 60000,
      inflationRate: 0.025,
      returnRates: [{ label: "6%", rate: 0.06 }],
      socialSecurityAnnual: 30000,
      ssStartAge: 67,
      asOfDate: AS_OF,
      individualAccounts,
      contributionSpecs,
    }),
  );
}

/** The first whole retired year, 2026: year 0 reports only its months left. */
const firstWholeYear = (result: ReturnType<typeof calculateProjection>) =>
  result.projectionByYear.find(
    (y) => y.phase === "decumulation" && y.year > AS_OF.getFullYear(),
  )!;

describe("R4 — decumulation Portfolio-continuing contributions land on each spec's own part", () => {
  it("routes each person's continuing contribution to THEIR OWN identically-named account", () => {
    const result = calculateProjection(makeInput());
    const firstDecumYear = firstWholeYear(result);
    expect(firstDecumYear).toBeDefined();

    const alexAcct = firstDecumYear.individualAccountBalances.find(
      (a) => a.name === "Long Term Brokerage" && a.ownerName === "Alex",
    )!;
    const samAcct = firstDecumYear.individualAccountBalances.find(
      (a) => a.name === "Long Term Brokerage" && a.ownerName === "Sam",
    )!;
    expect(alexAcct).toBeDefined();
    expect(samAcct).toBeDefined();

    // Each person's own contribution landed on THEIR account, not the
    // other's — allowing for limitGrowthRate's per-year growth factor
    // (baseAnnual x (1+limitGrowthRate)^yearIndex), not asserting the exact
    // un-grown baseAnnual. The two amounts are genuinely different (proving
    // this isn't accidentally passing via both being equal/zero) and each
    // is close to its OWN spec's baseAnnual, not the other spec's.
    expect(alexAcct.contribution).toBeGreaterThan(5900);
    expect(alexAcct.contribution).toBeLessThan(6300);
    expect(samAcct.contribution).toBeGreaterThan(3500);
    expect(samAcct.contribution).toBeLessThan(3800);

    // Sanity: total attributed contribution equals the sum of both specs —
    // nothing silently dropped, nothing double-counted onto one account.
    expect(alexAcct.contribution + samAcct.contribution).toBeGreaterThan(9400);
    expect(alexAcct.contribution + samAcct.contribution).toBeLessThan(10100);
  });

  it("a contribution linked to an account with no balance row yet shows on that account's own part", () => {
    const result = calculateProjection(
      makeInput({ kind: "performance", performanceAccountId: 777 }),
    );
    const firstDecumYear = firstWholeYear(result);
    const own = firstDecumYear.individualAccountBalances.find(
      (a) => a.accountKey === "acct:777:brokerage::afterTax::2",
    );
    expect(own?.contribution).toBeGreaterThan(3500);
    expect(own?.contribution).toBeLessThan(3800);
  });
});
