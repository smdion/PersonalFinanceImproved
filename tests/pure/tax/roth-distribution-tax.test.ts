/**
 * Tests for roth-distribution-tax.ts. Acceptance criteria exercised here:
 * conservation, the qualified test matching PENALTY_FREE_AGE exactly (no
 * second "59.5" definition), and joint accounts (no ownerBirth) treated
 * as qualified — matching withdrawal-eligibility.ts's identical handling.
 */
import { describe, it, expect } from "vitest";
import { splitRothWithdrawalForTax } from "@/lib/pure/tax/roth-distribution-tax";
import type { BasisDraw } from "@/lib/pure/accounts/roth-basis-tracking";
import { PENALTY_FREE_AGE } from "@/lib/constants";

function makeDraw(overrides: Partial<BasisDraw> = {}): BasisDraw {
  return {
    contributionDrawn: 0,
    conversionDrawn: 0,
    growthDrawn: 0,
    ...overrides,
  };
}

describe("splitRothWithdrawalForTax", () => {
  it("an account with no BasisDraw this year contributes nothing", () => {
    const result = splitRothWithdrawalForTax({
      accounts: [{ indKey: "a", ownerBirth: { year: 1990, month: 1 } }],
      draws: new Map(),
      year: 2026,
    });
    expect(result.taxableGrowth).toBe(0);
    expect(result.taxFreeAmount).toBe(0);
    expect(result.byKey.size).toBe(0);
  });

  it("qualified (age >= PENALTY_FREE_AGE): all growth is tax-free", () => {
    const birthYear = 2026 - 62; // age 62 in 2026
    const draws = new Map([
      ["a", makeDraw({ contributionDrawn: 1000, growthDrawn: 5000 })],
    ]);
    const result = splitRothWithdrawalForTax({
      accounts: [{ indKey: "a", ownerBirth: { year: birthYear, month: 1 } }],
      draws,
      year: 2026,
    });
    expect(result.taxableGrowth).toBe(0);
    expect(result.taxFreeAmount).toBe(6000);
    expect(result.byKey.get("a")).toEqual({
      taxableGrowth: 0,
      qualified: true,
    });
  });

  it("non-qualified (age < PENALTY_FREE_AGE): growth is taxable, basis stays tax-free", () => {
    const birthYear = 2026 - 50; // age 50 in 2026, well under 59.5
    const draws = new Map([
      [
        "a",
        makeDraw({
          contributionDrawn: 1000,
          conversionDrawn: 500,
          growthDrawn: 5000,
        }),
      ],
    ]);
    const result = splitRothWithdrawalForTax({
      accounts: [{ indKey: "a", ownerBirth: { year: birthYear, month: 1 } }],
      draws,
      year: 2026,
    });
    expect(result.taxableGrowth).toBe(5000);
    expect(result.taxFreeAmount).toBe(1500);
    expect(result.byKey.get("a")).toEqual({
      taxableGrowth: 5000,
      qualified: false,
    });
  });

  it("exact PENALTY_FREE_AGE boundary: qualified at exactly 59.5-equivalent integer age (60)", () => {
    // ageInYear is integer-granular; PENALTY_FREE_AGE=59.5 is only ever
    // crossed at integer age 60 (see ageInYear's docblock). Age 59 must
    // still be non-qualified, age 60 must be qualified.
    const yearAge59Birth = 2026 - 59;
    const yearAge60Birth = 2026 - 60;
    const draws = new Map([["a", makeDraw({ growthDrawn: 1000 })]]);

    const age59Result = splitRothWithdrawalForTax({
      accounts: [
        { indKey: "a", ownerBirth: { year: yearAge59Birth, month: 1 } },
      ],
      draws,
      year: 2026,
    });
    expect(age59Result.byKey.get("a")?.qualified).toBe(false);

    const age60Result = splitRothWithdrawalForTax({
      accounts: [
        { indKey: "a", ownerBirth: { year: yearAge60Birth, month: 1 } },
      ],
      draws,
      year: 2026,
    });
    expect(age60Result.byKey.get("a")?.qualified).toBe(true);
    expect(PENALTY_FREE_AGE).toBe(59.5);
  });

  it("in the year 59½ falls, the growth drawn before it is income: its share of the year's months", () => {
    // Born May 1967: 59½ in November 2026, January–November before it.
    const draws = new Map([["a", makeDraw({ growthDrawn: 1200 })]]);
    const result = splitRothWithdrawalForTax({
      accounts: [{ indKey: "a", ownerBirth: { year: 1967, month: 5 } }],
      draws,
      year: 2026,
    });
    expect(result.byKey.get("a")).toEqual({
      taxableGrowth: 1100,
      qualified: false,
    });
    expect(result.taxFreeAmount).toBe(100);
  });

  it("joint account (no ownerBirth) is treated as qualified", () => {
    const draws = new Map([["a", makeDraw({ growthDrawn: 3000 })]]);
    const result = splitRothWithdrawalForTax({
      accounts: [{ indKey: "a" }],
      draws,
      year: 2026,
    });
    expect(result.byKey.get("a")).toEqual({
      taxableGrowth: 0,
      qualified: true,
    });
  });

  it("conservation: taxableGrowth + taxFreeAmount === sum of all withdrawn dollars across accounts", () => {
    const draws = new Map([
      [
        "young",
        makeDraw({
          contributionDrawn: 2000,
          conversionDrawn: 1000,
          growthDrawn: 7000,
        }),
      ],
      ["old", makeDraw({ contributionDrawn: 500, growthDrawn: 4500 })],
      ["joint", makeDraw({ growthDrawn: 2500 })],
    ]);
    const totalWithdrawn = [...draws.values()].reduce(
      (s, d) => s + d.contributionDrawn + d.conversionDrawn + d.growthDrawn,
      0,
    );
    const result = splitRothWithdrawalForTax({
      accounts: [
        { indKey: "young", ownerBirth: { year: 2026 - 45, month: 1 } },
        { indKey: "old", ownerBirth: { year: 2026 - 70, month: 1 } },
        { indKey: "joint" },
      ],
      draws,
      year: 2026,
    });
    expect(result.taxableGrowth + result.taxFreeAmount).toBeCloseTo(
      totalWithdrawn,
      2,
    );
  });

  it("aggregates multiple non-qualified accounts' taxable growth", () => {
    const draws = new Map([
      ["a", makeDraw({ growthDrawn: 3000 })],
      ["b", makeDraw({ growthDrawn: 2000 })],
    ]);
    const result = splitRothWithdrawalForTax({
      accounts: [
        { indKey: "a", ownerBirth: { year: 2026 - 40, month: 1 } },
        { indKey: "b", ownerBirth: { year: 2026 - 45, month: 1 } },
      ],
      draws,
      year: 2026,
    });
    expect(result.taxableGrowth).toBe(5000);
  });
});

describe("Rule of 55 and Roth 401(k) earnings", () => {
  const draw = {
    contributionDrawn: 20000,
    conversionDrawn: 0,
    growthDrawn: 50000,
  } as BasisDraw;
  const split = (year: number) =>
    splitRothWithdrawalForTax({
      accounts: [{ indKey: "roth-401k", ownerBirth: { year: 1987, month: 1 } }],
      draws: new Map([["roth-401k", draw]]),
      year,
    });

  it("escapes the penalty but not the tax: at 58 the growth is ordinary income", () => {
    const r = split(2045);
    expect(r.taxableGrowth).toBe(50000);
    expect(r.taxFreeAmount).toBe(20000);
    expect(r.byKey.get("roth-401k")?.qualified).toBe(false);
  });

  it("in the year of 59½ (July 2046) January–July's growth is income; after that year, none", () => {
    expect(split(2046).taxableGrowth).toBe(29166.67);
    expect(split(2047).taxableGrowth).toBe(0);
  });
});
