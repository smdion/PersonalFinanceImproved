/**
 * Monte Carlo honesty check for the penalty-hard-exclusion behavior.
 *
 * Before this, `successRate` only checked `terminalBalance > 0`. A
 * household whose only remaining money was penalty-exposed (and therefore
 * off-limits under `avoidPenalizedWithdrawals: true`) would under-spend
 * every year it couldn't reach that money, keep a LARGER terminal balance
 * as a result, and score as MORE successful — exactly backwards. This test
 * proves the fix: for a household that retires several years before the
 * 59½ penalty-free age with insufficient penalty-free (brokerage/basis)
 * money to bridge that gap, `successRate` collapses once the exclusion is
 * on, even though every trial still ends with money left over.
 */
import { describe, it, expect } from "vitest";
import { calculateMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import {
  makeMCInput,
  IBBOTSON_CLASSES,
  make5050GlidePath,
} from "../../benchmarks/benchmark-helpers";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { capsFromBaseLimits, withCapsAge } from "../../helpers/irs-limit-caps";
import { shippedTaxTables } from "../../helpers/tax-data";
import { makeAccumulationDefaults } from "../fixtures/engine-fixtures";
import { onePerson } from "../../fixtures/engine-people";
import { engineInput, type FixtureInput } from "../fixtures/engine-input";

const AS_OF = new Date("2025-03-07");
const STOCK_BOND_CORRELATIONS = [
  { classAId: 1, classBId: 3, correlation: -0.1 },
];

function makeInput(overrides: Partial<FixtureInput> = {}): ProjectionInput {
  // The one person is the age the fixture states.
  const currentAge = overrides.currentAge ?? 37;
  return engineInput(
    withCapsAge<FixtureInput>({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.29,
        accountSplits: {
          "401k": 0.5,
          "403b": 0,
          hsa: 0.05,
          ira: 0.15,
          brokerage: 0.3,
        },
      }),
      decumulationDefaults: {
        withdrawalRate: 0.04,
        withdrawalRoutingMode: "percentage",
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
          ...shippedTaxTables(),
          rothBracketOverlay: true,
          traditionalFallbackRate: 0.22,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
        },
        avoidPenalizedWithdrawals: true,
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge,
      people: onePerson(AS_OF.getFullYear() - currentAge),
      retirementYear: AS_OF.getFullYear() + 18,
      projectionEndYear: AS_OF.getFullYear() + 58,
      currentSalary: 300000,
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
        currentAge: 37,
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
        taxFree: 1700000,
        afterTax: 30000,
        afterTaxBasis: 20000,
        hsa: 260000,
      },
      startingAccountBalances: {
        "401k": { structure: "roth_traditional", traditional: 900000, roth: 0 },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 260000 },
        ira: { structure: "roth_traditional", traditional: 0, roth: 1700000 },
        brokerage: {
          structure: "basis_tracking",
          balance: 30000,
          basis: 20000,
        },
      },
      annualExpenses: 94000,
      decumulationAnnualExpenses: 94000,
      inflationRate: 0.03,
      returnRates: [{ label: "7%", rate: 0.0727 }],
      socialSecurityAnnual: 0,
      ssStartAge: 67,
      asOfDate: AS_OF,
      ...overrides,
    }),
  );
}

/** Every account tracked, so the 401(k) (locked until 59½) and the HSA
 *  (non-medical penalty until 65) are penalty-exposed like the Roth growth:
 *  only the brokerage and the Roth basis are reachable before 59½ — a real
 *  gap. (Untracked, the aggregate 401(k)/HSA read as reachable money.) */
function makeRothIndividualAccounts(): IndividualAccountInput[] {
  const owner = {
    ownerName: "Owner",
    ownerPersonId: 1,
    parentCategory: "Retirement",
  };
  return [
    {
      name: "401k",
      category: "401k" as const,
      taxType: "preTax",
      startingBalance: 900000,
      ...owner,
      // Left the employer before 55: no Rule of 55.
      ruleOf55ForceIneligible: true,
    },
    {
      name: "HSA",
      category: "hsa" as const,
      taxType: "hsa",
      startingBalance: 260000,
      ...owner,
    },
    {
      name: "Brokerage",
      category: "brokerage" as const,
      taxType: "afterTax",
      startingBalance: 30000,
      startingBasis: 20000,
      ...owner,
    },
    {
      name: "Roth IRA",
      category: "ira" as const,
      taxType: "taxFree",
      startingBalance: 1700000,
      ownerName: "Owner",
      ownerPersonId: 1,
      parentCategory: "Retirement",
      rothBasisMeta: {
        year: 2025,
        contributionBasis: 40000,
        conversionBasis: 0,
        latestConversionYear: null,
        conversionLayers: [],
        isSeeded: false,
        updatedAt: new Date("2025-01-01"),
      },
    },
  ];
}

describe("Monte Carlo honesty (acceptance criterion 11)", () => {
  it("successRate falls when the exclusion is on for a household with a real 55->59½ penalty-free funding gap, even though trials still end with money left over", () => {
    const base = makeInput({
      // 54 today, retiring at 55: little time to build reachable money, so
      // the 55→59½ gap is real (the brokerage and Roth basis can't cover it).
      currentAge: 54,
      retirementYear: AS_OF.getFullYear() + 1,
      individualAccounts: makeRothIndividualAccounts(),
    });
    const mcOpts = {
      numTrials: 100,
      seed: 42,
      assetClasses: IBBOTSON_CLASSES,
      correlations: STOCK_BOND_CORRELATIONS,
      glidePath: make5050GlidePath(),
    };

    const withExclusion = calculateMonteCarlo(makeMCInput(base, mcOpts));
    const withoutExclusion = calculateMonteCarlo(
      makeMCInput(
        {
          ...base,
          decumulationDefaults: {
            ...base.decumulationDefaults,
            avoidPenalizedWithdrawals: false,
          },
        },
        mcOpts,
      ),
    );

    // The exclusion strictly lowers successRate for this household -- the
    // core honesty property C3 exists to guarantee.
    expect(withExclusion.successRate).toBeLessThan(
      withoutExclusion.successRate,
    );
    // And it's specifically attributed to the penalty exclusion, not random
    // noise -- penaltyAvoidedShortfallRate is the smoking gun a caller (like
    // the Coast FIRE card) uses to explain a low successRate as "money you
    // have but can't reach" rather than "you'll be broke."
    expect(withExclusion.penaltyAvoidedShortfallRate).toBeGreaterThan(0);
    expect(withoutExclusion.penaltyAvoidedShortfallRate).toBe(0);
  }, 60_000); // two runs of 100 trials: slow under coverage instrumentation in CI

  it("its failing futures fail for the locked money, and the reasons partition the failures (SIM-14)", () => {
    // DESIGN § the plan judge: a year short while money remains is a
    // penaltyGap when the money is locked, never "depleted" (November's
    // S17, every failure counted as depleted, survived every test).
    const r = calculateMonteCarlo(
      makeMCInput(
        makeInput({
          currentAge: 54,
          retirementYear: AS_OF.getFullYear() + 1,
          individualAccounts: makeRothIndividualAccounts(),
        }),
        {
          numTrials: 20,
          seed: 42,
          assetClasses: IBBOTSON_CLASSES,
          correlations: STOCK_BOND_CORRELATIONS,
          glidePath: make5050GlidePath(),
        },
      ),
    );
    const { depleted, penaltyGap, shortfall } = r.failureReasonRates;
    expect(r.successRate).toBeLessThan(1);
    expect(depleted + penaltyGap + shortfall).toBeCloseTo(
      1 - r.successRate,
      12,
    );
    expect(penaltyGap).toBeGreaterThan(depleted);
  }, 60_000);
});
