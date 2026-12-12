/**
 * Answer key, dollar rows against the IRS limits. Each figure is worked by
 * hand beside its case from the owner's decision and an invented household.
 *
 * Household (`tests/pure/fixtures/two-person-household.ts`): Ann 78 (born
 * 1948), Bo 65, MFJ; as of 2026-03-07; flat 0% returns and no inflation.
 * Ann works until 2035 on 100,000. Her IRA row pays 7,000 a year into her
 * Traditional IRA; the cases read 2027 and later, clear of year 0's share.
 */
import { describe, expect, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  ContributionSpec,
  EngineYearProjection,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";
import {
  makeAccumulationDefaults,
  paysInto,
} from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";
import { HELD_LIMIT_KEYS } from "@/lib/config/tax-limit-keys";

const annIra = withAccountId(acct("Ann IRA", "ira", 0, 1));

/** Ann's IRA row: 7,000 a year, growing with the limits unless `over` says. */
const iraRow = (over: Partial<ContributionSpec> = {}): ContributionSpec => ({
  category: "ira",
  name: "Ann IRA",
  method: "fixed_annual",
  value: 7_000,
  salaryFraction: 0,
  baseAnnual: 7_000,
  taxTreatment: "pre_tax",
  personId: 1,
  allocationPriority: 0,
  contributionScaling: "fixed_amount",
  parentCategory: "Retirement",
  contributionAccountId: 9,
  account: paysInto(annIra),
  ...over,
});

/** IRA limits stored for 2026 and 2027 (newest), no catch-up. */
function storedCaps(
  ira2026: number,
  ira2027: number,
): ProjectionInput["irsLimitCaps"] {
  const keys = (ira: number) => ({ ira_limit: ira, ira_catchup_limit: 0 });
  return {
    filingStatus: "MFJ",
    limits: keys(ira2027),
    limitsYear: 2027,
    earlierLimits: [{ year: 2026, limits: keys(ira2026) }],
    held: HELD_LIMIT_KEYS,
    people: [{ id: 1, birthYear: 1948 }],
    accounts: [{ personId: 1, accountType: "ira", hsaCoverageType: null }],
  };
}

function years(overrides: Parameters<typeof household>[1]) {
  return calculateProjection(
    household([annIra], {
      retirementYear: 2035,
      currentSalary: 100_000,
      projectionEndYear: 2030,
      contributionSpecs: [iraRow()],
      ...overrides,
    }),
  ).projectionByYear;
}

/** Year `year`'s IRA limit and the year's money over the limits. */
function iraYear(ys: EngineYearProjection[], year: number) {
  const y = ys.find((r) => r.year === year);
  if (y?.phase !== "accumulation") throw new Error(`${year} isn't working`);
  const slot = y.slots.find((s) => s.category === "ira")!;
  return { limit: slot.irsLimit, over: y.overflowToBrokerage };
}

describe("answer key: a dollar row follows its own limit's stored path (N44, RQ13)", () => {
  // The IRA limit is 7,000 in both stored years, 2026 and 2027 (newest),
  // and grows 2% a year after 2027: 7,140 in 2028. A row at the limit that
  // grows "like the limits" stays at it: 7,000 in 2027, 7,140 in 2028,
  // nothing over. Grown 2% a year from the as-of year, 2026, it would be
  // 7,140 in 2027 (140 over) and 7,282.80 in 2028 (142.80 over).
  it("limits/N44 [LIM-27] a row at a flat stored limit stays at it: 7,000, then 7,140, nothing over", () => {
    const ys = years({
      irsLimitCaps: storedCaps(7_000, 7_000),
      limitGrowthRate: 0.02,
    });
    const [y27, y28] = [iraYear(ys, 2027), iraYear(ys, 2028)];
    cents(
      {
        limit2027: y27.limit,
        over2027: y27.over,
        limit2028: y28.limit,
        over2028: y28.over,
      },
      { limit2027: 7_000, over2027: 0, limit2028: 7_140, over2028: 0 },
    );
  });

  // The stored IRA limit rises, 7,000 to 7,500. A row at half the 2026
  // limit, 3,500, follows its limit's path: 3,500 × 7,500 ÷ 7,000 =
  // 3,750 in 2027, and 3,750 × 1.02 = 3,825 in 2028.
  it("limits/N44:rising [LIM-27] a row follows its limit's stored rise: 3,500, then 3,750 and 3,825", () => {
    const ys = years({
      irsLimitCaps: storedCaps(7_000, 7_500),
      limitGrowthRate: 0.02,
      contributionSpecs: [iraRow({ value: 3_500, baseAnnual: 3_500 })],
    });
    const saved = (year: number) =>
      ys
        .find((r) => r.year === year)!
        .individualAccountBalances.find((r) => r.name === "Ann IRA")!
        .contribution;
    cents(
      { y2027: saved(2027), y2028: saved(2028) },
      { y2027: 3_750, y2028: 3_825 },
    );
  });
});

describe("answer key: only a rate an override sets caps the year's rows (rate ceiling)", () => {
  // Ann's 7,000 row is 7% of her flat 100,000 pay, so the plan's own rate is
  // 7%. The limits, and the row with them, grow 2%: 7,140 in 2027. The plan's
  // own rate is the rows' share of pay, so it caps nothing. An override's
  // 7% from 2027 caps the year at 100,000 × 7% = 7,000.
  const saved2027 = (overrides: Parameters<typeof household>[1]) => {
    const y = years({
      limitGrowthRate: 0.02,
      accumulationDefaults: makeAccumulationDefaults({
        contributionRate: 0.07,
      }),
      ...overrides,
    }).find((r) => r.year === 2027)!;
    return y.individualAccountBalances.find((r) => r.name === "Ann IRA")!
      .contribution;
  };
  it("eng/RC1 [ENG-33] the plan's own 7% leaves the row at 7,140", () => {
    expect(saved2027({})).toBeCloseTo(7_140, 2);
  });
  it("eng/RC1:set [ENG-33] an override's 7% caps the row at 7,000", () => {
    const set = [{ year: 2027, contributionRate: 0.07 }];
    expect(saved2027({ accumulationOverrides: set })).toBeCloseTo(7_000, 2);
  });
});
