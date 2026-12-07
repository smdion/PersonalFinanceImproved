/**
 * `socialSecurityForYear`'s per-person entries: nothing before the claim
 * month, the entry's amount from it, and a later amount from the month the
 * other spouse files (the spousal excess's start). B is born in June 1965,
 * so at 62 she is owed from July 2027; the worker files in March 2030.
 */
import { describe, expect, it } from "vitest";
import { socialSecurityForYear } from "@/lib/pure/engine/social-security-income";

const paid = (year: number) =>
  socialSecurityForYear(
    {
      socialSecurityEntries: [
        {
          personId: 2,
          personName: "B",
          annualAmount: 8_400,
          startAge: 62,
          birthYear: 1965,
          fromSpouseFiling: { year: 2030, month: 3, annualAmount: 12_900 },
        },
      ],
      socialSecurityAnnual: 0,
      ssStartAge: 67,
      asOfDate: new Date("2026-01-01"),
      people: [
        { personId: 2, birthYear: 1965, birthMonth: 6, medicarePartD: true },
      ],
    },
    year,
    1,
    { spendingShare: 1, planShare: 1 },
  ).ssIncome;

describe("socialSecurityForYear with a later spousal amount", () => {
  it("pays nothing before the claim year", () => {
    expect(paid(2026)).toBe(0);
  });

  it("pays the claim year from the month after the 62nd birthday month", () => {
    // July to December: 8,400 × 6/12.
    expect(paid(2027)).toBe(4_200);
  });

  it("pays the entry's amount until the spouse files", () => {
    expect(paid(2028)).toBe(8_400);
    expect(paid(2029)).toBe(8_400);
  });

  it("pays the later amount from the spouse's filing month on", () => {
    // January and February at 8,400 a year, March to December at 12,900.
    expect(paid(2030)).toBe(1_400 + 10_750);
    expect(paid(2031)).toBe(12_900);
    expect(paid(2040)).toBe(12_900);
  });

  it("an entry whose person isn't among the people throws", () => {
    expect(() =>
      socialSecurityForYear(
        {
          socialSecurityEntries: [
            {
              personId: 9,
              personName: "X",
              annualAmount: 1,
              startAge: 67,
              birthYear: 1960,
            },
          ],
          socialSecurityAnnual: 0,
          ssStartAge: 67,
          asOfDate: new Date("2026-01-01"),
          people: [
            {
              personId: 1,
              birthYear: 1960,
              birthMonth: 1,
              medicarePartD: true,
            },
          ],
        },
        2030,
        1,
        { spendingShare: 1, planShare: 1 },
      ),
    ).toThrow("isn't among the household's people");
  });
});
