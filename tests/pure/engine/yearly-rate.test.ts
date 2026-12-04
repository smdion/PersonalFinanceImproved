/**
 * A part year's figures as rates a year (UD-01): a retired year 0 with 10/12 of its year left
 * draws its share of its target, unless the RMD, whole by law, forces more.
 */
import { describe, expect, it } from "vitest";
import { yearlyDraw, yearlyRate } from "@/lib/pure/engine/yearly-rate";
import { calculateProjection, firstSpendingYear } from "@/lib/pure/engine";
import { acct, household } from "../fixtures/two-person-household";

const share = 10 / 12;

describe("yearlyRate", () => {
  it("a part year's amount over its share: 50,000 in 10/12 of a year is 60,000 a year", () => {
    expect(yearlyRate(50_000, share)).toBeCloseTo(60_000, 6);
  });
  it("a whole year's amount as it is", () => {
    expect(yearlyRate(50_000, null)).toBe(50_000);
  });
});

describe("yearlyDraw", () => {
  it("a target-driven part year: its target over its share (40,000 drawn of a 40,000 target is 48,000 a year)", () => {
    const y = { totalWithdrawal: 40_000, targetWithdrawal: 40_000 };
    expect(yearlyDraw({ ...y, proRateFraction: share })).toBeCloseTo(48_000, 6);
  });
  it("an RMD-forced part year: the RMD is already a year's, so 36,585.37 stays 36,585.37 (not 43,902.44)", () => {
    const y = { totalWithdrawal: 36_585.37, targetWithdrawal: 4_000 };
    expect(yearlyDraw({ ...y, proRateFraction: share })).toBe(36_585.37);
  });
  it("a short part year reads as short: 30,000 drawn of a 40,000 target at 10/12 is 36,000 a year, not 48,000", () => {
    const y = { totalWithdrawal: 30_000, targetWithdrawal: 40_000 };
    expect(yearlyDraw({ ...y, proRateFraction: share })).toBeCloseTo(36_000, 6);
  });
  it("a whole year reads as drawn, even below its target (a portfolio running out)", () => {
    const y = { totalWithdrawal: 30_000, targetWithdrawal: 40_000 };
    expect(yearlyDraw({ ...y, proRateFraction: null })).toBe(30_000);
  });
  it("a December year 0 has no share and spends nothing: the first year that spends is 2027, and nothing divides by 0", () => {
    const result = calculateProjection(
      household([acct("Traditional IRA", "ira", 1_000_000, 1)], {
        decumulationAnnualExpenses: 40_000,
        asOfDate: new Date(2026, 11, 20),
      }),
    );
    const first = firstSpendingYear(result.projectionByYear)!;
    expect(first.year).toBe(2027);
    expect(Number.isFinite(yearlyDraw(first))).toBe(true);
  });
});
