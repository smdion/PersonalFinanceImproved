/**
 * Which stored tax year a calendar year reads: the newest at or before it,
 * else the oldest. The IRS limit caps read their year's limits and grow
 * them from that year only (yearCapContext).
 */
import { describe, expect, it } from "vitest";
import { storedYearFor, yearIrsLimits } from "@/lib/pure/tax/stored-tax-year";
import { yearCapContext } from "@/lib/pure/engine/spec-routing";
import { capContributions } from "@/lib/pure/contributions/cap-contributions";

const caps = {
  limits: { "401k_employee_limit": 25_500 },
  limitsYear: 2027,
  earlierLimits: [
    { year: 2025, limits: { "401k_employee_limit": 23_500 } },
    { year: 2026, limits: { "401k_employee_limit": 24_500 } },
  ],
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
