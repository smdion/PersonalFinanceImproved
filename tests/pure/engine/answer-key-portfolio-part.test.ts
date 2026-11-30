/**
 * Answer key, a contribution slot's Portfolio part, per tax part (ENG-10):
 * a slot with Roth and Traditional parts fills each part on its own, the
 * Portfolio-parented specs first within it (`distributeContributions`). So
 * what an account cap cuts, and what the contribution-rate ceiling scales
 * (retirement contributions only, docs/DESIGN.md § Account Categories), is
 * counted per tax part. Invented households only.
 */
import { describe, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import {
  capSpecs,
  routeFromSpecs,
  slotLimits,
} from "@/lib/pure/engine/spec-routing";
import { applyRateCeiling } from "@/lib/pure/engine/projection-year-handlers/rate-ceiling";
import { noOverflow } from "@/lib/pure/engine/overflow-by-parent";
import { distributeContributions } from "@/lib/pure/engine/individual-accounts/contributions";
import { specKeyOf } from "@/lib/pure/engine/individual-accounts/ledger";
import { accountIdKeyOf } from "@/lib/pure/accounts/account-part";
import { keptShare } from "@/lib/pure/contributions/kept-share";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import {
  makeAccumulationConfig,
  makeContributionSpec,
  makeEmployerMatch,
  makeIndividualAccount,
  ON_THE_POT,
  paysInto,
} from "../fixtures/engine-fixtures";

/** Limits far above any amount here: only the household's own cap binds. */
const ROOMY_LIMITS = {
  "401k_employee_limit": 1e6,
  "401k_catchup_limit": 0,
  "401k_super_catchup_limit": 0,
  ira_limit: 1e6,
  ira_catchup_limit: 0,
  hsa_individual_limit: 1e6,
  hsa_family_limit: 1e6,
  hsa_catchup_limit: 0,
};

/** A fixed 401(k) amount for the year (fixed amounts grow with the 1.03 limit growth). */
const spec401k = (
  contributionAccountId: number,
  amount: number,
  taxTreatment: ContributionSpec["taxTreatment"],
  parentCategory: ContributionSpec["parentCategory"],
) =>
  makeContributionSpec({
    contributionAccountId,
    account: ON_THE_POT,
    category: "401k",
    method: "fixed_monthly",
    baseAnnual: amount / 1.03,
    taxTreatment,
    personId: contributionAccountId,
    parentCategory,
  });

/** Portfolio's Roth 10,000 and Retirement's Traditional 10,000 in one 401(k). */
const MIXED = [
  spec401k(1, 10_000, "tax_free", "Portfolio"),
  spec401k(2, 10_000, "pre_tax", "Retirement"),
];

function route(
  specs: ContributionSpec[],
  config: ReturnType<typeof makeAccumulationConfig>,
  limits: typeof ROOMY_LIMITS = ROOMY_LIMITS,
) {
  const employerMatch = makeEmployerMatch();
  const capped = capSpecs(
    specs,
    { projectedSalary: 100_000, salaryBase: 100_000, limitGrowthFactor: 1.03 },
    {
      ctx: { taxYear: 2030, filingStatus: "Single", limits },
      people: [
        { id: 1, birthYear: 1990 },
        { id: 2, birthYear: 1990 },
      ],
      employerMatch,
      wagesByPerson: null,
    },
  );
  const yearLimits = slotLimits(
    capped.groupLimits,
    Object.fromEntries(
      specs.map((sp, i) => [sp.category, capped.capped[i]!.cappedAnnual]),
    ),
  );
  return {
    ...routeFromSpecs(specs, capped, yearLimits, employerMatch, config),
    capped: capped.capped,
  };
}

describe("answer key: a slot's Portfolio part, per tax part", () => {
  it("eng/PT-1 [ENG-10] an account cap of 10,000 on Portfolio Roth 10,000 and Retirement Traditional 10,000: each parent overflows 5,000", () => {
    // The cap keeps the slot's Roth share (half): Roth 5,000, Traditional
    // 5,000. Portfolio's spec fills the Roth part and keeps 5,000 of its
    // 10,000; Retirement's fills the Traditional part and keeps 5,000.
    const config = makeAccumulationConfig();
    config.accountCaps["401k"] = 10_000;
    const { overflow, slots } = route(MIXED, config);
    cents(overflow, { Retirement: 5_000, Portfolio: 5_000 });
    const slot = slots.find((s) => s.category === "401k")!;
    cents(
      {
        portfolio: slot.portfolioContrib!,
        portfolioRoth: slot.portfolioRothContribution!,
      },
      { portfolio: 5_000, portfolioRoth: 5_000 },
    );
  });

  it("eng/PT-2 [ENG-10] a 5,000 rate ceiling on Portfolio Roth 10,000 and Retirement Traditional 10,000: Roth 10,000 kept, Traditional 5,000", () => {
    // The ceiling (5% of 100,000 pay) scales retirement money only: the
    // Traditional 10,000 is Retirement's, cut to 5,000; Portfolio's Roth
    // 10,000 stays whole. The slot holds 15,000.
    const config = makeAccumulationConfig({ contributionRate: 0.05 });
    const { slots } = route(MIXED, config);
    applyRateCeiling(
      slots,
      { kind: "contributing", rate: 0.05 },
      100_000,
      config,
      1,
      noOverflow(),
    );
    const slot = slots.find((s) => s.category === "401k")!;
    cents(
      {
        employee: slot.employeeContrib,
        roth: slot.rothContrib,
        traditional: slot.traditionalContrib,
      },
      { employee: 15_000, roth: 10_000, traditional: 5_000 },
    );
  });

  it("eng/PT-3 [ENG-10] the IRS limit of 23,500 on one person's Portfolio Roth 20,000 and Retirement Roth 10,000: each account keeps its capped amount", () => {
    // The limit keeps 23,500 of the person's 30,000, each spec by the same
    // share (47/60): Portfolio 15,666.67, Retirement 7,833.33. The slot's
    // Roth part holds 23,500 and its Portfolio part 15,666.67; the accounts
    // take the same, Portfolio's spec no more than its capped amount.
    const portfolioPart = makeIndividualAccount({
      name: "Portfolio 401k",
      taxType: "taxFree",
      parentCategory: "Portfolio",
      ownerPersonId: 1,
      startingBalance: 0,
    });
    const retirementPart = makeIndividualAccount({
      name: "Retirement 401k",
      taxType: "taxFree",
      parentCategory: "Retirement",
      ownerPersonId: 1,
      startingBalance: 0,
    });
    const ownedBy = (
      contributionAccountId: number,
      amount: number,
      parentCategory: ContributionSpec["parentCategory"],
      part: typeof portfolioPart,
    ) => ({
      ...spec401k(contributionAccountId, amount, "tax_free", parentCategory),
      personId: 1,
      account: paysInto(part),
    });
    const specs = [
      ownedBy(1, 20_000, "Portfolio", portfolioPart),
      ownedBy(2, 10_000, "Retirement", retirementPart),
    ];
    const { slots, capped } = route(specs, makeAccumulationConfig(), {
      ...ROOMY_LIMITS,
      "401k_employee_limit": 23_500,
    });
    const slot = slots.find((s) => s.category === "401k")!;
    const parts = [portfolioPart, retirementPart];
    const indBalance = new Map(parts.map((p) => [accountIdKeyOf(p), 0]));
    const { indContributions } = distributeContributions({
      // Employee money only: the fixture's match has no Traditional part to land in.
      slots: [{ ...slot, employerMatch: 0 }],
      keptShares: capped.map(keptShare),
      contributionSpecs: specs,
      indAccounts: parts,
      indKey: accountIdKeyOf,
      indBalance,
      indParentCat: new Map(
        parts.map((p) => [accountIdKeyOf(p), p.parentCategory!]),
      ),
      specToAccount: new Map(
        specs.map((sp, i) => [specKeyOf(sp), [accountIdKeyOf(parts[i]!)]]),
      ),
      accountsWithSpecs: new Set(parts.map(accountIdKeyOf)),
      projectedSalary: 100_000,
      currentSalary: 100_000,
      limitGrowthRate: 0.03,
      yearIndex: 1,
      proRate: 1,
      useRealContributions: false,
      overflow: noOverflow(),
      rampAmount: 0,
    });
    cents(
      {
        slotRoth: slot.rothContrib,
        slotPortfolioRoth: slot.portfolioRothContribution!,
        portfolio: indContributions.get(accountIdKeyOf(portfolioPart)) ?? 0,
        retirement: indContributions.get(accountIdKeyOf(retirementPart)) ?? 0,
      },
      {
        slotRoth: 23_500,
        slotPortfolioRoth: 15_666.67,
        portfolio: 15_666.67,
        retirement: 7_833.33,
      },
    );
  });
});
