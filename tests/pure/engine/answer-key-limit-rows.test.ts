/**
 * Answer key, dollar rows against the IRS limits. Each figure is worked by
 * hand beside its case from the owner's decision and an invented household.
 *
 * Household (`tests/pure/fixtures/two-person-household.ts`): Ann 78 (born
 * 1948), Bo 65, MFJ; as of 2026-03-07; flat 0% returns and no inflation.
 * Ann works until 2035 on 100,000. Her IRA row pays 7,000 a year into her
 * Traditional IRA; the cases read 2027 and later, clear of year 0's share.
 */
import { describe } from "vitest";
import { xfail } from "../../fixtures/answer-key";
import { calculateProjection } from "@/lib/pure/engine";
import type {
  ContributionSpec,
  EngineYearProjection,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { acct, household } from "../fixtures/two-person-household";
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";

const N44 = `v0.11.3 RN4 N44 "A dollar row grows with its limits as stored, then at the limit growth rate" (Q-RET-NUMBERS-ANSWERS RQ13)`;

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

describe("answer key: a dollar row at a limit that stays flat as stored (N44, RQ13)", () => {
  // The IRA limit is 7,000 in both stored years, 2026 and 2027 (newest),
  // and grows 2% a year after 2027: 7,140 in 2028. A row at the limit that
  // grows "like the limits" stays at it: 7,000 in 2027, 7,140 in 2028,
  // nothing over. Today the row grows 2% a year from the as-of year,
  // 2026: 7,140 in 2027 (140 over) and 7,282.80 in 2028 (142.80 over).
  xfail({
    id: "limits/N44 [LIM-27]",
    todo: N44,
    run: () => {
      const ys = years({
        irsLimitCaps: storedCaps(7_000, 7_000),
        limitGrowthRate: 0.02,
      });
      const [y27, y28] = [iraYear(ys, 2027), iraYear(ys, 2028)];
      return {
        limit2027: y27.limit,
        over2027: y27.over,
        limit2028: y28.limit,
        over2028: y28.over,
      };
    },
    expected: { limit2027: 7_000, over2027: 0, limit2028: 7_140, over2028: 0 },
    today: {
      limit2027: 7_000,
      over2027: 140,
      limit2028: 7_140,
      over2028: 142.8,
    },
  });
});
