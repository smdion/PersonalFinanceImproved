/**
 * The month a benefit starts (20 CFR 404.311; at 62 the month after,
 * POMS RS 00615.010) and the share of a year it is owed.
 */
import { describe, expect, it } from "vitest";
import {
  shareOfYearOwed,
  socialSecurityStartMonth,
} from "@/lib/pure/retirement/social-security-start";

describe("socialSecurityStartMonth", () => {
  it("is the birth month of the claim-age year from 63 on", () => {
    expect(socialSecurityStartMonth(1960, 6, 67)).toEqual({
      year: 2027,
      month: 6,
    });
    expect(socialSecurityStartMonth(1960, 12, 70)).toEqual({
      year: 2030,
      month: 12,
    });
  });

  it("is the month after at 62, a December birth's the next January", () => {
    expect(socialSecurityStartMonth(1965, 6, 62)).toEqual({
      year: 2027,
      month: 7,
    });
    expect(socialSecurityStartMonth(1965, 12, 62)).toEqual({
      year: 2028,
      month: 1,
    });
  });
});

describe("shareOfYearOwed", () => {
  const june2027 = { year: 2027, month: 6 };

  it("owes nothing before the start year and all of every later year", () => {
    expect(shareOfYearOwed(june2027, 2026)).toBe(0);
    expect(shareOfYearOwed(june2027, 2028)).toBe(1);
  });

  it("owes the start year its months left: June to December, 7 of 12", () => {
    expect(shareOfYearOwed(june2027, 2027)).toBe(7 / 12);
    expect(shareOfYearOwed({ year: 2027, month: 1 }, 2027)).toBe(1);
    expect(shareOfYearOwed({ year: 2027, month: 12 }, 2027)).toBe(1 / 12);
  });
});
