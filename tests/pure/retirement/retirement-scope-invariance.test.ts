/**
 * Retirement answers ignore Portfolio money (v0.8.11 A7 — the gate for the
 * retirement-scope work). Portfolio accounts (savings outside the
 * retirement plan) are never spent in retirement, so adding one — or
 * saving into one — must leave every retirement answer unchanged within
 * $1: yearly retirement balances, the plan verdict, sustainable spending,
 * simulation success / bands / failure ages, Coast FIRE, the Social
 * Security claiming pick and the bracket-target pick.
 *
 * Portfolio Traditional money is left out on purpose: its RMDs are real
 * (the IRS doesn't care how accounts are categorized) — the one documented
 * coupling.
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import { calculateMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import { assessPlan } from "@/lib/pure/retirement/plan-outcome";
import { findCoastFireAge } from "@/lib/pure/retirement/coast-fire";
import { sweepClaimingAges } from "@/lib/pure/retirement/social-security";
import { optimizeRothBracketTarget } from "@/lib/pure/retirement/withdrawal-bracket-optimizer";
import type {
  ContributionSpec,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import { taxTypeOnSide } from "@/lib/config/tax-treatment-buckets";
import {
  CORRELATIONS,
  IBBOTSON_CLASSES,
  make5050GlidePath,
  makeMCInput,
  makeStandardInput,
  AS_OF,
} from "../../benchmarks/benchmark-helpers";
import { shippedTaxTables } from "../../helpers/tax-data";
import { withAccountId } from "../fixtures/engine-input";
import { paysInto } from "../fixtures/engine-fixtures";

const MFJ_BRACKETS = [
  { threshold: 23850, baseWithholding: 0, rate: 0.1 },
  { threshold: 96950, baseWithholding: 7310, rate: 0.12 },
  { threshold: 206700, baseWithholding: 20480, rate: 0.22 },
  { threshold: 394600, baseWithholding: 61818, rate: 0.24 },
  { threshold: 501050, baseWithholding: 87366, rate: 0.32 },
];

const account = (
  name: string,
  category: IndividualAccountInput["category"],
  taxType: IndividualAccountInput["taxType"],
  startingBalance: number,
  extra: Partial<IndividualAccountInput> = {},
): IndividualAccountInput =>
  withAccountId({
    name,
    category,
    taxType,
    startingBalance,
    ownerPersonId: 1,
    ownerName: "Alex",
    parentCategory: "Retirement",
    ...extra,
  });

const spec = (
  name: string,
  category: ContributionSpec["category"],
  annual: number,
  taxTreatment: ContributionSpec["taxTreatment"],
  parentCategory: string,
  contributionAccountId: number,
): ContributionSpec => ({
  name,
  category,
  method: "fixed_monthly",
  value: annual / 12,
  salaryFraction: 1,
  baseAnnual: annual,
  taxTreatment,
  allocationPriority: 0,
  parentCategory,
  personId: 1,
  ownerName: "Alex",
  contributionAccountId,
  // It pays the account of its name.
  account: paysInto(
    account(name, category, taxTypeOnSide(category, undefined), 0, {
      parentCategory,
    }),
  ),
});

/** A working household whose buckets, per-category balances and
 *  individual accounts all describe the same money. */
function household(): ProjectionInput {
  const base = makeStandardInput({
    currentAge: 35,
    retirementYear: AS_OF.getFullYear() + 25,
  });
  return {
    ...base,
    birthYear: 1991,
    filingStatus: "MFJ",
    socialSecurityEntries: [
      {
        personId: 1,
        personName: "Alex",
        annualAmount: 36000,
        startAge: 67,
        birthYear: 1991,
      },
    ],
    decumulationDefaults: {
      ...base.decumulationDefaults,
      withdrawalRoutingMode: "bracket_filling",
      distributionTaxRates: {
        ...shippedTaxTables(),
        ...base.decumulationDefaults.distributionTaxRates,
        rothBracketTarget: 0.12,
        taxBrackets: MFJ_BRACKETS,
      },
    },
    individualAccounts: [
      account("401k", "401k", "preTax", 80000),
      account("401k", "401k", "taxFree", 20000),
      account("IRA", "ira", "preTax", 30000),
      account("IRA", "ira", "taxFree", 20000),
      account("HSA", "hsa", "hsa", 15000),
      account("Retirement brokerage", "brokerage", "afterTax", 30000, {
        startingBasis: 20000,
      }),
    ],
    contributionSpecs: [
      spec("401k", "401k", 20000, "pre_tax", "Retirement", 1),
    ],
    baseYearContributions: {
      "401k": 20000,
      "403b": 0,
      hsa: 0,
      ira: 0,
      brokerage: 0,
    },
  };
}

/** The same household plus a $1M Portfolio brokerage. */
function withPortfolioBrokerage(input: ProjectionInput): ProjectionInput {
  const amount = 1_000_000;
  const basis = 600_000;
  return {
    ...input,
    individualAccounts: [
      ...input.individualAccounts,
      account("Long-term brokerage", "brokerage", "afterTax", amount, {
        startingBasis: basis,
        parentCategory: "Portfolio",
      }),
    ],
  };
}

/** …and saving $12k a year into it (the rate ceiling doesn't bind). */
function withPortfolioSavings(input: ProjectionInput): ProjectionInput {
  const p = withPortfolioBrokerage(input);
  return {
    ...p,
    contributionSpecs: [
      ...p.contributionSpecs!,
      spec(
        "Long-term brokerage",
        "brokerage",
        12000,
        "after_tax",
        "Portfolio",
        2,
      ),
    ],
    baseYearContributions: { ...p.baseYearContributions!, brokerage: 12000 },
  };
}

const variants: [string, (i: ProjectionInput) => ProjectionInput][] = [
  ["a $1M Portfolio brokerage", withPortfolioBrokerage],
  ["saving into a Portfolio brokerage", withPortfolioSavings],
];

describe.each(variants)("retirement answers ignore %s", (_, addPortfolio) => {
  const base = household();
  const portfolio = addPortfolio(base);

  it("yearly retirement balances, the verdict and sustainable spending", () => {
    const a = calculateProjection(base);
    const b = calculateProjection(portfolio);
    expect(b.projectionByYear).toHaveLength(a.projectionByYear.length);
    a.projectionByYear.forEach((y, i) =>
      expect(
        Math.abs(
          b.projectionByYear[i]!.retirementBalance - y.retirementBalance,
        ),
        `${y.year}`,
      ).toBeLessThan(1),
    );
    expect(assessPlan(b)).toEqual(assessPlan(a));
    expect(b.sustainableWithdrawal).toBeCloseTo(a.sustainableWithdrawal, 0);
    expect(b.retirementDepletionAge).toBe(a.retirementDepletionAge);
  });

  // Two 60-trial Simulations: their own timeout, so a loaded machine's slow
  // run doesn't fail it.
  it("simulation success, bands and failure ages", () => {
    const mc = (input: ProjectionInput) =>
      calculateMonteCarlo(
        makeMCInput(input, {
          numTrials: 60,
          seed: 7,
          assetClasses: IBBOTSON_CLASSES,
          correlations: CORRELATIONS,
          glidePath: make5050GlidePath(),
        }),
      );
    const a = mc(base);
    const b = mc(portfolio);
    expect(b.successRate).toBe(a.successRate);
    expect(b.failureReasonRates).toEqual(a.failureReasonRates);
    expect(b.distributions.failureAge).toEqual(a.distributions.failureAge);
    a.percentileBands.forEach((band, i) =>
      expect(
        Math.abs(b.percentileBands[i]!.p50 - band.p50),
        `age ${band.age}`,
      ).toBeLessThan(1),
    );
  }, 60_000);

  it("Coast FIRE, the claiming-age pick and the bracket-target pick", () => {
    const coastA = findCoastFireAge(base);
    const coastB = findCoastFireAge(portfolio);
    expect(coastB.coastFireAge).toBe(coastA.coastFireAge);
    expect(coastB.status).toBe(coastA.status);

    const claim = (input: ProjectionInput) =>
      sweepClaimingAges({
        input: { ...input, socialSecurityEntries: undefined },
        personId: 1,
        pia: 30000,
        dateOfBirth: "1991-06-15",
        ages: [62, 67, 70],
      }).recommendedAge;
    expect(claim(portfolio)).toBe(claim(base));

    expect(optimizeRothBracketTarget(portfolio).recommendedTarget).toBe(
      optimizeRothBracketTarget(base).recommendedTarget,
    );
  });
});
