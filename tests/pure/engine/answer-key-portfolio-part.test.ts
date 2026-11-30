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
import type { ContributionSpec } from "@/lib/pure/engine/types";
import {
  makeAccumulationConfig,
  makeContributionSpec,
  makeEmployerMatch,
  ON_THE_POT,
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
) {
  const employerMatch = makeEmployerMatch();
  const capped = capSpecs(
    specs,
    { projectedSalary: 100_000, salaryBase: 100_000, limitGrowthFactor: 1.03 },
    {
      ctx: { taxYear: 2030, filingStatus: "Single", limits: ROOMY_LIMITS },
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
  return routeFromSpecs(specs, capped, yearLimits, employerMatch, config);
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
});
