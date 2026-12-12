/**
 * Which stored tax year a calendar year reads: the newest at or before it,
 * else the oldest. The IRS limit caps read their year's limits and grow
 * them from that year only (yearCapContext).
 */
import { describe, expect, it } from "vitest";
import {
  readIrsLimitGrowthRate,
  storedYearFor,
  yearIrsLimit,
  yearIrsLimits,
} from "@/lib/pure/tax/stored-tax-year";
import { rowLimitGrowth } from "@/lib/pure/engine/contribution-projection";
import {
  IRS_LIMIT_GROWTH_RATE,
  IRS_LIMIT_GROWTH_RATE_MAX,
} from "@/lib/constants";
import { yearCapContext } from "@/lib/pure/engine/spec-routing";
import { capContributions } from "@/lib/pure/contributions/cap-contributions";

const caps = {
  limits: { "401k_employee_limit": 25_500 },
  limitsYear: 2027,
  earlierLimits: [
    { year: 2025, limits: { "401k_employee_limit": 23_500 } },
    { year: 2026, limits: { "401k_employee_limit": 24_500 } },
  ],
  held: [],
};

describe("storedYearFor", () => {
  const year = (y: number) => y;
  it("takes the newest stored year at or before the year", () => {
    expect(storedYearFor([2024, 2026], 2027, year, 2026)).toBe(2026);
    expect(storedYearFor([2024, 2026], 2027, year, 2025)).toBe(2024);
  });

  it("takes the newest for its year and every later one", () => {
    expect(storedYearFor([2026], 2027, year, 2027)).toBe(2027);
    expect(storedYearFor([2026], 2027, year, 2040)).toBe(2027);
  });

  it("takes the oldest for a year before every stored one", () => {
    expect(storedYearFor([2025, 2026], 2027, year, 2020)).toBe(2025);
    expect(storedYearFor([], 2027, year, 2020)).toBe(2027);
  });
});

describe("yearIrsLimits", () => {
  it("each stored year reads its own limits, not grown", () => {
    expect(yearIrsLimits(caps, 2026, 0.02)).toEqual(caps.earlierLimits[1]);
    expect(yearIrsLimits(caps, 2027, 0.02)).toEqual({
      year: 2027,
      limits: caps.limits,
    });
  });

  it("a year past the newest reads the newest, grown from its year", () => {
    expect(yearIrsLimits(caps, 2028, 0.02)).toEqual({
      year: 2027,
      limits: { "401k_employee_limit": 26_010 },
    });
  });

  it("a held limit (a fixed-by-law amount, rate or year) holds; every other grows", () => {
    const limits = {
      hsa_family_limit: 9_000,
      hsa_catchup_limit: 1_000,
      fica_ss_rate: 0.062,
      obbba_senior_deduction_sunset_year: 2028,
      a_household_key: 500,
    };
    const held = [
      "hsa_catchup_limit",
      "fica_ss_rate",
      "obbba_senior_deduction_sunset_year",
    ];
    expect(
      yearIrsLimits({ limits, limitsYear: 2027, held }, 2029, 0.02).limits,
    ).toEqual({
      hsa_family_limit: 9_363.6,
      hsa_catchup_limit: 1_000,
      fica_ss_rate: 0.062,
      obbba_senior_deduction_sunset_year: 2028,
      a_household_key: 520.2,
    });
  });
});

describe("yearIrsLimit and rowLimitGrowth — a row follows its limit's stored path", () => {
  const key = "401k_employee_limit";
  const plan = (asOf: number, limitsYear = caps.limitsYear) => ({
    irsLimitCaps: { ...caps, limitsYear },
    limitGrowthRate: 0.02,
    asOfDate: new Date(Date.UTC(asOf, 5, 1)),
  });
  const row = { category: "401k" as const, hsaCoverageType: null };

  it("one limit, as stored, then grown unrounded past the newest year", () => {
    expect(yearIrsLimit(caps, key, 2026, 0.02)).toBe(24_500);
    expect(yearIrsLimit(caps, key, 2029, 0.02)).toBeCloseTo(26_530.2, 6);
    expect(yearIrsLimit(caps, "no_such_limit", 2026, 0.02)).toBeUndefined();
  });

  it("a held limit holds, as yearIrsLimits holds it", () => {
    const fixed = {
      limits: { hsa_catchup_limit: 1_000 },
      limitsYear: 2027,
      held: ["hsa_catchup_limit"],
    };
    expect(yearIrsLimit(fixed, "hsa_catchup_limit", 2029, 0.02)).toBe(1_000);
    expect(
      yearIrsLimit({ ...fixed, held: [] }, "hsa_catchup_limit", 2029, 0.02),
    ).toBeCloseTo(1_040.4, 6);
  });

  it("a row grows by its limit's own ratio: 25,500 ÷ 24,500 into 2027", () => {
    expect(rowLimitGrowth(plan(2026), 2026)(row)).toBe(1);
    expect(rowLimitGrowth(plan(2026), 2027)(row)).toBeCloseTo(25.5 / 24.5, 12);
    expect(rowLimitGrowth(plan(2026), 2028)(row)).toBeCloseTo(
      (25.5 / 24.5) * 1.02,
      12,
    );
  });

  it("a newest stored year before the as-of year, or no IRS limit, grows at the rate", () => {
    expect(rowLimitGrowth(plan(2029), 2031)(row)).toBeCloseTo(1.0404, 12);
    const brokerage = { category: "brokerage" as const, hsaCoverageType: null };
    expect(rowLimitGrowth(plan(2026), 2028)(brokerage)).toBeCloseTo(1.0404, 12);
  });
});

describe("capContributions — the pages' year-0 caps are the engine's row 0", () => {
  const capped = (asOf: Date) =>
    capContributions(
      caps,
      0.02,
      [],
      new Map(),
      { status: "Single" },
      asOf,
      [],
      [],
      [],
    ).limitsMap["401k_employee_limit"];
  const engineYear0 = (year: number) =>
    yearCapContext(
      {
        irsLimitCaps: {
          ...caps,
          filingStatus: "Single",
          people: [],
          accounts: [],
        },
        limitGrowthRate: 0.02,
      },
      year,
    ).limits["401k_employee_limit"];

  it("as of a stored year: that year's limit", () => {
    expect(capped(new Date(2026, 2, 7))).toBe(24_500);
    expect(engineYear0(2026)).toBe(24_500);
  });

  it("as of a year past the newest: the newest grown, as the engine's row 0", () => {
    expect(capped(new Date(2029, 2, 7))).toBe(26_530.2);
    expect(engineYear0(2029)).toBe(26_530.2);
  });
});

describe("yearCapContext — limits grow from their own year", () => {
  const input = {
    irsLimitCaps: { ...caps, filingStatus: "Single", people: [], accounts: [] },
    limitGrowthRate: 0.02,
  };
  const limit = (year: number) =>
    yearCapContext(input, year).limits["401k_employee_limit"];

  it("a stored year's limit is its own, not grown", () => {
    expect(limit(2026)).toBe(24_500);
    expect(limit(2027)).toBe(25_500);
  });

  it("a year past the newest grows the newest by the years since it", () => {
    expect(limit(2028)).toBe(26_010);
    expect(limit(2029)).toBe(26_530.2);
  });
});

describe("readIrsLimitGrowthRate: the stored setting, bounded", () => {
  it("reads a stored rate, else the constant", () => {
    expect(readIrsLimitGrowthRate("0.03")).toEqual({ rate: 0.03 });
    expect(readIrsLimitGrowthRate(undefined)).toEqual({
      rate: IRS_LIMIT_GROWTH_RATE,
    });
    expect(readIrsLimitGrowthRate("not a rate")).toEqual({
      rate: IRS_LIMIT_GROWTH_RATE,
    });
  });

  it("bounds a rate outside [0, MAX] and names the stored one", () => {
    expect(readIrsLimitGrowthRate("-0.01")).toEqual({
      rate: 0,
      clampedFrom: -0.01,
    });
    expect(readIrsLimitGrowthRate("5")).toEqual({
      rate: IRS_LIMIT_GROWTH_RATE_MAX,
      clampedFrom: 5,
    });
  });
});
