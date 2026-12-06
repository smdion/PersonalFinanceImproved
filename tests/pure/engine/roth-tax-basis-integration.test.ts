/**
 * Full-pipeline integration test for Roth growth-vs-basis taxability.
 *
 * Acceptance criteria exercised here:
 *   4. Both paths agree — the withdrawal-solver estimate and the real
 *      decumulation execution must not diverge on rothTaxableGrowth for the
 *      same routed slots. Not asserted directly (both paths aren't
 *      separately inspectable from calculateProjection's output), but
 *      criterion 9 below would fail if they silently diverged, since the
 *      estimate feeds the gross-up factor that sizes the real withdrawal.
 *   5. The estimate must not mutate real state — proven structurally here
 *      by running the SAME projection twice (real determinism) rather than
 *      by inspecting internal Maps (out of this file's reach).
 *   9. An under-59½ household with Roth growth withdrawals must show a
 *      strictly higher taxCost than an otherwise-identical household whose
 *      Roth owner is already qualified (59½+) — never lower, in any year
 *      where non-qualified growth was actually drawn.
 *
 * Both fixtures hold currentAge/retirementAge/projectionEndAge (and so RMD
 * timing, SS timing, expenses) IDENTICAL -- only the Roth owner's birth
 * year differs (a second person, the primary, owns the rest) -- isolating
 * the effect to Roth tax treatment alone, not a confound from some other
 * age-driven engine behavior.
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { capsFromBaseLimits, withCapsAge } from "../../helpers/irs-limit-caps";
import { shippedTaxTables } from "../../helpers/tax-data";
import { makeAccumulationDefaults } from "../fixtures/engine-fixtures";
import { onePerson } from "../../fixtures/engine-people";
import { engineInput, type FixtureInput } from "../fixtures/engine-input";

const AS_OF = new Date("2025-03-07");

function makeInput(overrides: Partial<FixtureInput> = {}): ProjectionInput {
  return engineInput(
    withCapsAge({
      budgetContributionLines: 0,
      accumulationDefaults: makeAccumulationDefaults({
        accountSplits: {
          "401k": 0.4,
          "403b": 0,
          hsa: 0.1,
          ira: 0.15,
          brokerage: 0.35,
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
          rothBracketOverlay: true,
          ...shippedTaxTables(),
          traditionalFallbackRate: 0.22,
          roth: 0,
          hsa: 0,
          brokerage: 0.15,
        },
        // This suite isolates Roth growth-vs-basis taxability from the
        // separate v0.7.8 penalty-hard-exclusion feature (which would
        // otherwise stop growth from being drawn at all pre-59½, defeating
        // the premise this test is built on).
        avoidPenalizedWithdrawals: false,
      },
      accumulationOverrides: [],
      decumulationOverrides: [],
      currentAge: 45,
      people: onePerson(AS_OF.getFullYear() - 45),
      retirementYear: AS_OF.getFullYear() + 5,
      projectionEndYear: AS_OF.getFullYear() + 13,
      currentSalary: 150000,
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
        currentAge: 45,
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
        preTax: 80000,
        taxFree: 150000,
        afterTax: 30000,
        afterTaxBasis: 20000,
        hsa: 15000,
      },
      startingAccountBalances: {
        "401k": { structure: "roth_traditional", traditional: 80000, roth: 0 },
        "403b": { structure: "roth_traditional", traditional: 0, roth: 0 },
        hsa: { structure: "single_bucket", balance: 15000 },
        ira: { structure: "roth_traditional", traditional: 0, roth: 150000 },
        brokerage: {
          structure: "basis_tracking",
          balance: 30000,
          basis: 20000,
        },
      },
      annualExpenses: 72000,
      decumulationAnnualExpenses: 72000,
      inflationRate: 0.025,
      returnRates: [{ label: "7%", rate: 0.07 }],
      socialSecurityAnnual: 36000,
      ssStartAge: 67,
      asOfDate: AS_OF,
      ...overrides,
    }),
  );
}

/** The fixture's other money, tracked as accounts so they and the
 *  per-category balances describe the same household. A second person
 *  owns it, the same in every case, so only the Roth owner's age differs
 *  between the qualified and non-qualified runs. */
function otherAccounts(): IndividualAccountInput[] {
  const owner = {
    ownerName: "Bob",
    ownerPersonId: 2,
    parentCategory: "Retirement",
  };
  return [
    {
      name: "401k",
      category: "401k" as const,
      taxType: "preTax",
      startingBalance: 80000,
      ...owner,
    },
    {
      name: "HSA",
      category: "hsa" as const,
      taxType: "hsa",
      startingBalance: 15000,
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
  ];
}

/** The household with the Roth owner (person 1) born in `ownerBirthYear`:
 *  Bob (person 2, the fixture's 45-year-old) is the primary person. */
function makeRothHousehold(ownerBirthYear: number) {
  return {
    primaryPersonId: 2,
    people: [
      { personId: 2, birthYear: AS_OF.getFullYear() - 45, birthMonth: 1 },
      { personId: 1, birthYear: ownerBirthYear, birthMonth: 1 },
    ],
    individualAccounts: makeRothIndividualAccounts(),
  };
}

function makeRothIndividualAccounts(): IndividualAccountInput[] {
  return [
    ...otherAccounts(),
    {
      name: "Roth IRA",
      category: "ira" as const,
      taxType: "taxFree",
      startingBalance: 150000,
      ownerName: "Alice",
      ownerPersonId: 1,
      parentCategory: "Retirement",
      // Small tracked basis relative to balance -- most of what's drawn
      // over the projection will be growth, maximizing the tax-treatment
      // difference between the qualified and non-qualified fixtures.
      rothBasisMeta: {
        year: 2025,
        contributionBasis: 15000,
        conversionBasis: 0,
        latestConversionYear: null,
        conversionLayers: [],
        isSeeded: false,
        updatedAt: new Date("2025-01-01"),
      },
    },
  ];
}

describe("Roth growth-vs-basis taxability — full pipeline", () => {
  it("a non-qualified (under 59½) Roth owner pays strictly more tax than an otherwise-identical qualified owner, in years growth is drawn", () => {
    // Never crosses 59.5 across the whole decumulation window (retire at
    // 50, end at 58) -- isolates the effect to basis-vs-growth taxability,
    // not the age gate flipping mid-projection.
    const nonQualifiedInput = makeInput(makeRothHousehold(1980)); // age 45-53 over the projection window
    // Already well past 59.5 for the entire window.
    const qualifiedInput = makeInput(makeRothHousehold(1955)); // age 70-78 over the projection window

    const nonQualifiedResult = calculateProjection(nonQualifiedInput);
    const qualifiedResult = calculateProjection(qualifiedInput);

    const isDecumYear = (
      yr: (typeof nonQualifiedResult.projectionByYear)[number],
    ): yr is Extract<typeof yr, { phase: "decumulation" }> =>
      yr.phase === "decumulation";

    const nonQualifiedYears =
      nonQualifiedResult.projectionByYear.filter(isDecumYear);
    const qualifiedYears = qualifiedResult.projectionByYear.filter(isDecumYear);

    let sawGrowthDrawnYearWithHigherTax = false;
    for (let i = 0; i < nonQualifiedYears.length; i++) {
      const nq = nonQualifiedYears[i];
      const q = qualifiedYears[i];
      if (!nq || !q) continue;
      const nqRoth = nq.individualAccountBalances.find(
        (a) => a.name === "Roth IRA",
      );
      const nqWithdrawal = nqRoth?.draw?.withdrawal ?? 0;
      const nqBasisDrawn = nqRoth?.roth?.drawn?.basis ?? 0;
      const grewthDrawnThisYear = nqWithdrawal - nqBasisDrawn;
      if (grewthDrawnThisYear > 1 && nq.taxCost != null && q.taxCost != null) {
        // Never lower -- acceptance criterion 9's "never decreases" clause.
        expect(nq.taxCost).toBeGreaterThanOrEqual(q.taxCost - 0.01);
        if (nq.taxCost > q.taxCost + 0.01) {
          sawGrowthDrawnYearWithHigherTax = true;
        }
      }
    }

    expect(sawGrowthDrawnYearWithHigherTax).toBe(true);
  });

  it("determinism: running the same projection twice produces identical taxCost (estimate never leaks state across runs)", () => {
    const input = makeInput(makeRothHousehold(1980));
    const result1 = calculateProjection(input);
    const result2 = calculateProjection(input);
    expect(result1.sustainableWithdrawal).toBe(result2.sustainableWithdrawal);
    expect(
      result1.projectionByYear.map((y) =>
        "taxCost" in y ? y.taxCost : undefined,
      ),
    ).toEqual(
      result2.projectionByYear.map((y) =>
        "taxCost" in y ? y.taxCost : undefined,
      ),
    );
  });
});
