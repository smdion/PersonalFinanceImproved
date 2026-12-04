/**
 * Retiring in year 0 (retirementAge === currentAge), as of 2026-04-14: 9 of
 * 12 months left (April–December). Year 0 is the retirement year, so it runs
 * as one; a job ending June 30 splits it at that month (ENG-04, UD-02).
 */
import { describe, it, expect } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import {
  makeRetiringMidyearInput,
  RETIRING_MIDYEAR_AS_OF,
} from "../../fixtures/profiles/retiring-midyear";

const year0 = (work?: number) => {
  const input = makeRetiringMidyearInput();
  const y = calculateProjection(
    work === undefined
      ? input
      : { ...input, retirementYearWorkMonths: { 1: work } },
  ).projectionByYear[0]!;
  if (y.phase !== "decumulation") throw new Error("year 0 isn't retired");
  return y;
};

describe("engine: retiring in year 0", () => {
  it("year 0 is a retirement year, at age 65", () => {
    expect(year0().age).toBe(65);
  });

  // April–June, 3 work months: pay 100,000 × 3/12 = 25,000, saved at 10%:
  // 2,500; the 6 months after them, July–December, spend (6/12).
  it("a job ending June 30 pays its 3 work months 25,000, saves 2,500, and the year spends 6/12", () => {
    const y = year0(3);
    expect(y.workPay?.total).toBeCloseTo(25_000, 2);
    expect(y.workContributions?.employee).toBeCloseTo(2_500, 2);
    expect(y.proRateFraction).toBeCloseTo(0.5, 10);
  });

  it("with no work months its pay is left out and it spends its 9 months left (0.75)", () => {
    const y = year0();
    expect(y.workPay).toBeUndefined();
    expect(y.proRateFraction).toBeCloseTo(0.75, 10);
  });

  it("total projection spans the expected number of years", () => {
    // currentAge=65, projectionEndAge=90 → 26 years, 65 through 90
    const input = makeRetiringMidyearInput();
    const result = calculateProjection(input);
    expect(result.projectionByYear.length).toBe(26);
  });

  it("asOfDate round-trip: fixture uses 2026-04-14 wall clock", () => {
    // month=3 (April), day=14 (≤15) → monthsRemaining = 12-3 = 9 → fraction = 0.75
    expect(RETIRING_MIDYEAR_AS_OF.getMonth()).toBe(3); // April
    expect(RETIRING_MIDYEAR_AS_OF.getDate()).toBe(14);
  });
});
