/**
 * Answer key, the year's overflow by parent (ENG-10, ENG-12): money over its
 * IRS limit or account cap is still its parent's money, so Portfolio's goes
 * to a Portfolio brokerage (a projected one when the household has none) and
 * Retirement's to a Retirement brokerage. The rate ceiling scales Retirement
 * money only, a gap year cuts Portfolio's as Portfolio saving, and a slot
 * too small for the overflow trims Retirement's part first. Invented
 * households only.
 */
import { assert, describe, expect, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import {
  capSpecs,
  routeFromSpecs,
  slotLimits,
} from "@/lib/pure/engine/spec-routing";
import { applyRateCeiling } from "@/lib/pure/engine/projection-year-handlers/rate-ceiling";
import { fundGapYearSaving } from "@/lib/pure/engine/projection-year-handlers/gap-year-saving";
import type { OverflowByParent } from "@/lib/pure/engine/overflow-by-parent";
import { distributeContributions } from "@/lib/pure/engine/individual-accounts/contributions";
import { specKeyOf } from "@/lib/pure/engine/individual-accounts/ledger";
import { declareOpeningParts } from "@/lib/pure/engine/opening-state";
import { calculateProjection } from "@/lib/pure/engine";
import { accountIdKeyOf } from "@/lib/pure/accounts/account-part";
import type { IndividualAccountInput } from "@/lib/pure/accounts/account-balances.types";
import type { ContributionSpec } from "@/lib/pure/engine/types";
import type { AccumulationSlot } from "@/lib/pure/engine/types/routing";
import {
  isOverflowTarget,
  isRetirementMoney,
} from "@/lib/config/account-types";
import { roundToCents, sumBy } from "@/lib/utils/math";
import {
  makeAccumulationConfig,
  makeContributionSpec,
  makeEmployerMatch,
  makeIndividualAccount,
  paysInto,
} from "../fixtures/engine-fixtures";
import {
  annRoth,
  couple,
  portfolioRoth,
  portfolioSavingSpecs,
} from "../fixtures/gap-year-couple";
import { acct } from "../fixtures/two-person-household";

/** Limits far above any amount here, but the 401(k)'s own. */
const limitsWith401k = (limit: number) => ({
  "401k_employee_limit": limit,
  "401k_catchup_limit": 0,
  "401k_super_catchup_limit": 0,
  ira_limit: 1e6,
  ira_catchup_limit: 0,
  hsa_individual_limit: 1e6,
  hsa_family_limit: 1e6,
  hsa_catchup_limit: 0,
});
const ROOMY = limitsWith401k(1e6);

const part = (
  name: string,
  category: IndividualAccountInput["category"],
  taxType: IndividualAccountInput["taxType"],
  parentCategory: string,
) =>
  makeIndividualAccount({
    name,
    category,
    taxType,
    parentCategory,
    startingBalance: 0,
  });

const portfolio401k = part("Portfolio 401k", "401k", "taxFree", "Portfolio");
const retirement401k = part("Retirement 401k", "401k", "preTax", "Retirement");
const portfolioBrokerage = part(
  "Portfolio brokerage",
  "brokerage",
  "afterTax",
  "Portfolio",
);
const retirementBrokerage = part(
  "Retirement brokerage",
  "brokerage",
  "afterTax",
  "Retirement",
);
const EVERY_PART = [
  portfolio401k,
  retirement401k,
  portfolioBrokerage,
  retirementBrokerage,
];

/** A fixed 401(k) amount for the year into `into` (fixed amounts grow with the 1.03 limit growth). */
const spec401k = (
  contributionAccountId: number,
  amount: number,
  into: IndividualAccountInput,
) =>
  makeContributionSpec({
    contributionAccountId,
    name: into.name,
    account: paysInto(into),
    category: "401k",
    method: "fixed_monthly",
    baseAnnual: amount / 1.03,
    // Portfolio's 401(k) part is its Roth one, Retirement's its Traditional.
    taxTreatment: into === portfolio401k ? "tax_free" : "pre_tax",
    personId: contributionAccountId,
    parentCategory: into.parentCategory,
  });

function route(
  specs: ContributionSpec[],
  config = makeAccumulationConfig(),
  limits = ROOMY,
) {
  const employerMatch = makeEmployerMatch();
  const capped = capSpecs(
    specs,
    {
      projectedSalary: 100_000,
      salaryBase: 100_000,
      limitGrowthFactor: () => 1.03,
    },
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

/** The year routed under a 23,500 401(k) limit and no account cap. */
const underLimit = (specs: ContributionSpec[]) =>
  route(specs, makeAccumulationConfig(), limitsWith401k(23_500));

/** The year's spread to `parts`: each one's contribution and overflow. */
function spread(
  specs: ContributionSpec[],
  routed: {
    slots: AccumulationSlot[];
    capped: { cappedAnnual: number }[];
  },
  overflow: OverflowByParent,
  parts: IndividualAccountInput[] = EVERY_PART,
) {
  const key = accountIdKeyOf;
  const { indContributions, indOverflow } = distributeContributions({
    // Employee money only: no match here.
    slots: routed.slots.map((s) => ({ ...s, employerMatch: 0 })),
    cappedAmounts: routed.capped.map((c) => c.cappedAnnual),
    contributionSpecs: specs,
    indAccounts: parts,
    indKey: key,
    indBalance: new Map(parts.map((p) => [key(p), 0])),
    indParentCat: new Map(parts.map((p) => [key(p), p.parentCategory!])),
    // Each spec pays the part it is named after.
    specToAccount: new Map(
      specs.map((sp) => [
        specKeyOf(sp),
        [key(parts.find((p) => p.name === sp.name)!)],
      ]),
    ),
    accountsWithSpecs: new Set<string>(),
    specCuts: specs.map(() => 0),
    proRate: 1,
    useRealContributions: false,
    overflow,
    rampAmount: 0,
  });
  return (p: IndividualAccountInput) => ({
    contribution: indContributions.get(key(p)) ?? 0,
    overflow: indOverflow.get(key(p)) ?? 0,
  });
}

describe("answer key: the year's overflow by parent", () => {
  it("eng/OF-1 [ENG-12] Portfolio Roth 30,000 over a 23,500 limit, with a Portfolio brokerage: its 6,500 lands there", () => {
    const specs = [spec401k(1, 30_000, portfolio401k)];
    const routed = underLimit(specs);
    const brokerageSlot = routed.slots.find((s) =>
      isOverflowTarget(s.category),
    )!;
    const of = spread(specs, routed, routed.overflow);
    cents(
      {
        overflowPortfolio: routed.overflow.Portfolio,
        overflowRetirement: routed.overflow.Retirement,
        brokerageSlotPortfolio: brokerageSlot.portfolioContrib!,
        portfolio401k: of(portfolio401k).contribution,
        portfolioBrokerage: of(portfolioBrokerage).overflow,
        retirementBrokerage: of(retirementBrokerage).overflow,
      },
      {
        overflowPortfolio: 6_500,
        overflowRetirement: 0,
        brokerageSlotPortfolio: 6_500,
        portfolio401k: 23_500,
        portfolioBrokerage: 6_500,
        retirementBrokerage: 0,
      },
    );
  });

  it("eng/OF-2 [ENG-12] a Portfolio Roth IRA of 20,000 a year with no Portfolio brokerage: a projected Portfolio brokerage takes its overflow", () => {
    const input = couple(
      {
        contributionSpecs: [
          { ...portfolioSavingSpecs[0]!, value: 20_000, baseAnnual: 20_000 },
        ],
      },
      [
        annRoth(),
        acct("Bo Brokerage", "brokerage", 400_000, 2, "afterTax"),
        portfolioRoth,
      ],
    );
    const projected = "Portfolio Brokerage (projected)";
    expect(
      declareOpeningParts(input.individualAccounts, input).map((p) => p.name),
    ).toContain(projected);
    const row = calculateProjection(input).projectionByYear.find(
      (r) => r.year === 2029,
    )!;
    assert(row.phase === "accumulation", "2029 is a working year");
    const overflowTo = (portfolio: boolean) =>
      roundToCents(
        sumBy(
          row.sliceTotals.filter(
            (s) =>
              isOverflowTarget(s.category) &&
              isRetirementMoney(s.parentCategory) !== portfolio,
          ),
          (s) => s.overflowContribution ?? 0,
        ),
      );
    expect(row.overflowToBrokerage).toBeGreaterThan(0);
    cents(
      { portfolio: overflowTo(true), retirement: overflowTo(false) },
      { portfolio: row.overflowToBrokerage, retirement: 0 },
    );
  });

  it("eng/OF-3 [ENG-12] an account cap of 10,000 on Portfolio Roth 10,000 and Retirement Traditional 10,000: each brokerage takes its own parent's 5,000", () => {
    const specs = [
      spec401k(1, 10_000, portfolio401k),
      spec401k(2, 10_000, retirement401k),
    ];
    const config = makeAccumulationConfig();
    config.accountCaps["401k"] = 10_000;
    const routed = route(specs, config);
    const of = spread(specs, routed, routed.overflow);
    cents(
      {
        portfolio401k: of(portfolio401k).contribution,
        retirement401k: of(retirement401k).contribution,
        portfolioBrokerage: of(portfolioBrokerage).overflow,
        retirementBrokerage: of(retirementBrokerage).overflow,
      },
      {
        portfolio401k: 5_000,
        retirement401k: 5_000,
        portfolioBrokerage: 5_000,
        retirementBrokerage: 5_000,
      },
    );
  });

  it("eng/OF-4 [ENG-12] Retirement Traditional 30,000 over a 23,500 limit: its 6,500 lands in the Retirement brokerage, none in the Portfolio one", () => {
    const specs = [spec401k(2, 30_000, retirement401k)];
    const routed = underLimit(specs);
    const of = spread(specs, routed, routed.overflow);
    cents(
      {
        retirementBrokerage: of(retirementBrokerage).overflow,
        portfolioBrokerage: of(portfolioBrokerage).overflow,
      },
      { retirementBrokerage: 6_500, portfolioBrokerage: 0 },
    );
  });

  it("eng/OF-5 [ENG-10] a 5,000 rate ceiling over OF-3's capped year: Retirement's 401(k) part and overflow halve, Portfolio's stay whole", () => {
    // Retirement money: 5,000 in the 401(k) and 5,000 of overflow; the
    // ceiling (5% of 100,000 pay) halves both. Portfolio's 5,000 in the
    // 401(k) and 5,000 of overflow are kept.
    const specs = [
      spec401k(1, 10_000, portfolio401k),
      spec401k(2, 10_000, retirement401k),
    ];
    const config = makeAccumulationConfig({ contributionRate: 0.05 });
    config.accountCaps["401k"] = 10_000;
    const { slots, overflow } = route(specs, config);
    const ceiling = applyRateCeiling(
      slots,
      { kind: "contributing", rate: 0.05 },
      100_000,
      config,
      1,
      overflow,
    );
    const employee = (brokerage: boolean) =>
      slots.find((s) => isOverflowTarget(s.category) === brokerage)!
        .employeeContrib;
    cents(
      {
        employee401k: employee(false),
        employeeBrokerage: employee(true),
        overflowRetirement: ceiling.specOverflow.Retirement,
        overflowPortfolio: ceiling.specOverflow.Portfolio,
      },
      {
        employee401k: 7_500,
        employeeBrokerage: 7_500,
        overflowRetirement: 2_500,
        overflowPortfolio: 5_000,
      },
    );
  });

  it("eng/OF-6 [ENG-10] a gap year whose pay covers 27,000 of Portfolio's 30,000: its overflow is cut as Portfolio saving", () => {
    // Portfolio saving is 30,000 (23,500 in the 401(k), 6,500 over the
    // limit); the pay covers 27,000, so the spec keeps 0.9 of itself:
    // 27,000, of which 3,500 overflows.
    const specs = [spec401k(1, 30_000, portfolio401k)];
    const sizeFor = (s: ContributionSpec[] | undefined) => underLimit(s ?? []);
    const needOf = ({ slots }: { slots: AccumulationSlot[] }) =>
      Math.max(
        0,
        roundToCents(sumBy(slots, (s) => s.portfolioContrib ?? 0)) - 27_000,
      );
    const funded = fundGapYearSaving(specs, 0, sizeFor(specs), sizeFor, needOf);
    cents(
      {
        skipped: funded.skipped,
        overflowPortfolio: funded.sized.overflow.Portfolio,
      },
      { skipped: 3_000, overflowPortfolio: 3_500 },
    );
  });

  it("eng/OF-7 [ENG-12] year 0's brokerage slot holds 400 of Retirement 300 and Portfolio 500 overflow: Retirement's trims first, Portfolio keeps 400", () => {
    const routed = {
      slots: [
        {
          category: "brokerage",
          irsLimit: 0,
          effectiveLimit: 0,
          employerMatch: 0,
          employeeContrib: 400,
          rothContrib: 0,
          traditionalContrib: 400,
          remainingSpace: 0,
          cappedByAccount: false,
          cappedByTaxType: false,
          overflowAmount: 0,
        } satisfies AccumulationSlot,
      ],
      capped: [],
    };
    const of = spread([], routed, { Retirement: 300, Portfolio: 500 });
    cents(
      {
        portfolioBrokerage: of(portfolioBrokerage).overflow,
        retirementBrokerage: of(retirementBrokerage).overflow,
      },
      { portfolioBrokerage: 400, retirementBrokerage: 0 },
    );
  });
});
