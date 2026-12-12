/**
 * Answer key, Auto Maximize rows. Each figure is worked by hand beside its
 * case from the owner's decision and an invented household.
 *
 * Household (`tests/pure/fixtures/two-person-household.ts`): Ann 78 (born
 * 1948, so her IRA catch-up applies), Bo 65, MFJ; as of 2026-03-07; flat 0%
 * returns and no inflation. Ann works until 2035 on a flat 100,000. Her IRA
 * limit is stored for 2026 (7,000 and a 1,000 catch-up) and 2027 (7,500 and
 * 1,000), and grows 2% a year after 2027: her IRA room is 8,500 in 2027 and
 * 7,650 + 1,020 = 8,670 in 2028. A maximize row takes that room each year
 * from 2027; year 0 keeps the row's stored amount.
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
import { paysInto } from "../fixtures/engine-fixtures";
import { withAccountId } from "../fixtures/engine-input";

const annIra = withAccountId(acct("Ann IRA", "ira", 0, 1));
const annRoth = withAccountId(acct("Ann Roth IRA", "ira", 0, 1, "taxFree"));

/** Ann's Traditional IRA row: `dollars` a year as the same dollars, with Auto Maximize on. */
const tradRow = (
  dollars: number,
  over: Partial<ContributionSpec> = {},
): ContributionSpec => ({
  category: "ira",
  name: "Ann IRA",
  method: "fixed_annual",
  value: dollars,
  salaryFraction: 0,
  baseAnnual: dollars,
  taxTreatment: "pre_tax",
  personId: 1,
  allocationPriority: 0,
  contributionScaling: "fixed_dollars",
  parentCategory: "Retirement",
  contributionAccountId: 9,
  account: paysInto(annIra),
  maximize: { weight: dollars, part: 1 },
  ...over,
});

/** Ann's Roth IRA row: `dollars` a year as the same dollars, Auto Maximize on unless `over` says. */
const rothRow = (
  dollars: number,
  over: Partial<ContributionSpec> = {},
): ContributionSpec =>
  tradRow(dollars, {
    name: "Ann Roth IRA",
    taxTreatment: "tax_free",
    contributionAccountId: 10,
    account: paysInto(annRoth),
    maximize: { weight: dollars, part: 1 },
    ...over,
  });

/** IRA limits stored for 2026 and 2027 (newest), with Ann's catch-up. */
const CAPS: ProjectionInput["irsLimitCaps"] = {
  filingStatus: "MFJ",
  limits: { ira_limit: 7_500, ira_catchup_limit: 1_000 },
  limitsYear: 2027,
  earlierLimits: [
    { year: 2026, limits: { ira_limit: 7_000, ira_catchup_limit: 1_000 } },
  ],
  people: [{ id: 1, birthYear: 1948 }],
  accounts: [{ personId: 1, accountType: "ira", hsaCoverageType: null }],
};

function years(
  specs: ContributionSpec[],
  overrides: Parameters<typeof household>[1] = {},
  accounts = [annIra, annRoth],
) {
  return calculateProjection(
    household(accounts, {
      retirementYear: 2035,
      currentSalary: 100_000,
      projectionEndYear: 2030,
      irsLimitCaps: CAPS,
      limitGrowthRate: 0.02,
      contributionSpecs: specs,
      ...overrides,
    }),
  ).projectionByYear;
}

/** What `name`'s part saved in `year`. */
const saved = (ys: EngineYearProjection[], year: number, name: string) =>
  ys
    .find((r) => r.year === year)!
    .individualAccountBalances.find((r) => r.name === name)!.contribution;

describe("answer key: an Auto Maximize row takes its room each year (N47; owner RQ14 (a), Q-RN4-MORE)", () => {
  // Stored at 8,000 as the same dollars, the row would stay at 8,000. Maximized,
  // it takes the room: 8,500 in 2027 and 8,670 in 2028, nothing over.
  it("limits/N47 [LIM-27] a maximize row takes its room: 8,500, then 8,670", () => {
    const ys = years([tradRow(8_000)]);
    const over = (year: number) => {
      const y = ys.find((r) => r.year === year);
      if (y?.phase !== "accumulation") throw new Error(`${year} isn't working`);
      return y.overflowToBrokerage;
    };
    cents(
      {
        y2027: saved(ys, 2027, "Ann IRA"),
        y2028: saved(ys, 2028, "Ann IRA"),
        over2027: over(2027),
        over2028: over(2028),
      },
      { y2027: 8_500, y2028: 8_670, over2027: 0, over2028: 0 },
    );
  });

  // Two maximize rows in one limit split the room by their year-0 money
  // (the owner's rule): 6,000 and 2,000 are 3/4 and 1/4, so 8,500 × 3/4 = 6,375
  // and 8,500 × 1/4 = 2,125.
  it("limits/N47:share [LIM-27] two maximize rows split the room 3:1 by year-0 money: 6,375 and 2,125", () => {
    const ys = years([tradRow(6_000), rothRow(2_000)]);
    cents(
      {
        trad: saved(ys, 2027, "Ann IRA"),
        roth: saved(ys, 2027, "Ann Roth IRA"),
      },
      { trad: 6_375, roth: 2_125 },
    );
  });

  // A row without the flag keeps its money first: 2,000 to the Roth IRA leaves
  // 8,500 − 2,000 = 6,500 for the maximize row.
  it("limits/N47:held [LIM-27] the other rows' money comes first: 6,500 beside a 2,000 row", () => {
    const ys = years([tradRow(6_000), rothRow(2_000, { maximize: undefined })]);
    cents(
      {
        trad: saved(ys, 2027, "Ann IRA"),
        roth: saved(ys, 2027, "Ann Roth IRA"),
      },
      { trad: 6_500, roth: 2_000 },
    );
  });

  // The flag beats percent of pay (the owner's rule): 5% of 100,000 would be 5,000;
  // maximized, the row takes the 8,500 room.
  it("limits/N47:percent [LIM-27] a percent-of-pay row with the flag takes the room: 8,500, not 5,000", () => {
    const pct = tradRow(5_000, {
      method: "percent_of_salary",
      value: 0.05,
      salaryFraction: 1,
    });
    expect(saved(years([pct]), 2027, "Ann IRA")).toBeCloseTo(8_500, 2);
  });

  // Year 0 keeps the row's stored amount: the plan's 2026 saves what the same
  // row without the flag saves.
  it("limits/N47:year0 [LIM-27] year 0 keeps the stored amount", () => {
    const flagged = saved(years([tradRow(8_000)]), 2026, "Ann IRA");
    const plain = saved(
      years([tradRow(8_000, { maximize: undefined })]),
      2026,
      "Ann IRA",
    );
    expect(flagged).toBeCloseTo(plain, 2);
  });

  // A split year's room is the room × the work share (the owner's rule): Ann retires
  // in 2027 after 6 work months, 8,500 × 6/12 = 4,250.
  it("limits/N47:split [LIM-27] a split year's work months take room × work share: 4,250", () => {
    const ys = years([tradRow(8_000)], {
      retirementYear: 2027,
      retirementYearWorkMonths: { 1: 6 },
    });
    expect(saved(ys, 2027, "Ann IRA")).toBeCloseTo(4_250, 2);
  });

  // Two maximize rows split the split year's room by weight too: 6,375 × 6/12
  // = 3,187.50 and 2,125 × 6/12 = 1,062.50.
  it("limits/N47:split-share [LIM-27] a split year's two maximize rows: 3,187.50 and 1,062.50", () => {
    const ys = years([tradRow(6_000), rothRow(2_000)], {
      retirementYear: 2027,
      retirementYearWorkMonths: { 1: 6 },
    });
    cents(
      {
        trad: saved(ys, 2027, "Ann IRA"),
        roth: saved(ys, 2027, "Ann Roth IRA"),
      },
      { trad: 3_187.5, roth: 1_062.5 },
    );
  });

  // A year with no one at work saves nothing: Ann's work ends with 2027, so the
  // maximize row puts in 8,500 in 2027 and 0 in 2028.
  it("limits/N47:away [LIM-27] a year away from work saves nothing: 8,500, then 0", () => {
    const ys = years([tradRow(8_000)], {
      workingYearsByPerson: { 1: { start: null, end: 2027 } },
    });
    cents(
      { y2027: saved(ys, 2027, "Ann IRA"), y2028: saved(ys, 2028, "Ann IRA") },
      { y2027: 8_500, y2028: 0 },
    );
  });

  // Pay 30,000. A maximized pre-tax 401(k) takes its 20,000 + 5,000 catch-up room,
  // which leaves 30,000 − 25,000 = 5,000 of pay for the maximized IRA (IRC
  // 219(b)(1)(B)): 25,000 and 5,000 in 2027, and nothing over to brokerage.
  it("limits/N47:pay [LIM-27] a maximize row's room is never overflow: 25,000 and 5,000, 0 over", () => {
    const ann401k = withAccountId(acct("Ann 401k", "401k", 0, 1));
    const k401 = tradRow(1_000, {
      category: "401k",
      name: "Ann 401k",
      contributionAccountId: 11,
      account: paysInto(ann401k),
    });
    const k401Limits = {
      "401k_employee_limit": 20_000,
      "401k_catchup_limit": 5_000,
    };
    const ys = years(
      [k401, tradRow(1_000)],
      {
        currentSalary: 30_000,
        salaryByPerson: { 1: 30_000 },
        irsLimitCaps: {
          ...CAPS,
          limits: { ...CAPS.limits, ...k401Limits },
          earlierLimits: (CAPS.earlierLimits ?? []).map((e) => ({
            ...e,
            limits: { ...e.limits, ...k401Limits },
          })),
          accounts: [
            ...CAPS.accounts,
            { personId: 1, accountType: "401k", hsaCoverageType: null },
          ],
        },
      },
      [ann401k, annIra],
    );
    const y = ys.find((r) => r.year === 2027)!;
    if (y.phase !== "accumulation") throw new Error("2027 isn't working");
    cents(
      {
        k401: saved(ys, 2027, "Ann 401k"),
        ira: saved(ys, 2027, "Ann IRA"),
        over: y.overflowToBrokerage,
      },
      { k401: 25_000, ira: 5_000, over: 0 },
    );
  });

  // Retired since 2013, a Portfolio IRA row that continues after retirement
  // reports its retired months' money: maximized, the 8,500 room in 2027,
  // not its stored 8,000.
  it("limits/N47:retired [LIM-27] a continuing Portfolio row reports its room in retirement: 8,500", () => {
    const portfolioIra = withAccountId({
      ...acct("Ann IRA", "ira", 0, 1),
      parentCategory: "Portfolio",
    });
    const row = tradRow(8_000, {
      parentCategory: "Portfolio",
      retirementBehavior: "continues_after_retirement",
      account: paysInto(portfolioIra),
    });
    const ys = years([row], { retirementYear: 2013 }, [portfolioIra]);
    const y = ys.find((r) => r.year === 2027)!;
    if (y.phase !== "decumulation") throw new Error("2027 isn't retired");
    expect(y.brokerageContribution).toBeCloseTo(8_500, 2);
  });
});
