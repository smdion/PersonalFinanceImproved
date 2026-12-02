import { describe, it, expect } from "vitest";
import {
  limitAge,
  ageOnDate,
  countPeople,
  countReachingAgeRule,
  reachesAgeRule,
  shareOfYearBeforeAge,
} from "@/lib/pure/household/age";

describe("shareOfYearBeforeAge (59½, by birth month)", () => {
  // The month 59½ is reached in counts as before it: its day isn't read.
  it.each([
    // Born May 1967: 59½ in November 2026, so January–November are before.
    [{ year: 1967, month: 5 }, 2026, 11 / 12],
    [{ year: 1967, month: 5 }, 2027, 0],
    [{ year: 1967, month: 5 }, 2025, 1],
    // Born June: 59½ in December of the year of 59, the whole year before.
    [{ year: 1967, month: 6 }, 2026, 1],
    [{ year: 1967, month: 6 }, 2027, 0],
    // Born July: 59½ in January of the year of 60.
    [{ year: 1967, month: 7 }, 2026, 1],
    [{ year: 1967, month: 7 }, 2027, 1 / 12],
    // Born August: 59½ in February of the year of 60.
    [{ year: 1967, month: 8 }, 2027, 2 / 12],
    // Born December: 59½ in June of the year of 60.
    [{ year: 1967, month: 12 }, 2027, 6 / 12],
    [{ year: 1967, month: 12 }, 2028, 0],
    // Born January: 59½ in July of the year of 59.
    [{ year: 1967, month: 1 }, 2026, 7 / 12],
  ])("born %o, %i: %d of the year before 59½", (birth, year, share) => {
    expect(shareOfYearBeforeAge(birth, "penaltyFree", year)).toBeCloseTo(
      share,
      12,
    );
  });
});

describe("reachesAgeRule (age at Dec 31)", () => {
  it("QCD from the year the person reaches 70½, by birth month", () => {
    // Born June 1956: 70½ in December 2026. Born July 1956: January 2027.
    expect(reachesAgeRule(1956, "qcd", 2026, 6)).toBe(true);
    expect(reachesAgeRule(1956, "qcd", 2026, 7)).toBe(false);
    expect(reachesAgeRule(1956, "qcd", 2027, 12)).toBe(true);
    expect(reachesAgeRule(1957, "qcd", 2026, 1)).toBe(false);
  });

  it("QCD refuses a person with no birth month", () => {
    expect(() => reachesAgeRule(1956, "qcd", 2026)).toThrow(/birth month/);
  });

  it("Medicare from the year the person turns 65", () => {
    expect(reachesAgeRule(1962, "medicare", 2026)).toBe(false);
    expect(reachesAgeRule(1961, "medicare", 2026)).toBe(true);
  });

  it("a return's 65+ deductions from the year the person turns 65", () => {
    // Ledgr reads the birth year; tax/D6 (a January 1 birthday) waits on
    // the full date.
    expect(reachesAgeRule(1962, "taxAge65", 2026)).toBe(false);
    expect(reachesAgeRule(1961, "taxAge65", 2026)).toBe(true);
  });
});

describe("countPeople", () => {
  it("counts one person per birth year", () => {
    expect(countPeople([1958, 1963])).toBe(2);
  });

  it("without birth years, the household is one person", () => {
    expect(countPeople(undefined)).toBe(1);
    expect(countPeople([])).toBe(1);
  });
});

describe("countReachingAgeRule", () => {
  it("counts each person from their birth year", () => {
    expect(countReachingAgeRule([1958, 1963], 68, "medicare", 2026)).toBe(1);
    expect(countReachingAgeRule([1958, 1960], 0, "medicare", 2026)).toBe(2);
  });

  it("without birth years, the representative age stands for one person", () => {
    expect(countReachingAgeRule(undefined, 65, "medicare", 2026)).toBe(1);
    expect(countReachingAgeRule([], 64, "medicare", 2026)).toBe(0);
  });
});

describe("limitAge", () => {
  it("is the year minus the stored birth year", () => {
    expect(limitAge("1980-12-31", 2026)).toBe(46);
    expect(limitAge("1980-01-01", 2026)).toBe(46);
  });
});

describe("ageOnDate", () => {
  it("counts the birthday once it has passed", () => {
    expect(ageOnDate("1980-06-15", new Date(2026, 5, 20))).toBe(46);
    expect(ageOnDate("1980-06-15", new Date(2026, 5, 10))).toBe(45);
  });

  it("reads the stored date as a local calendar day in any time zone", () => {
    // Born 1960-01-01: 66 on Dec 31 2026, 67 on Jan 1 2027 (`pnpm test:tz`
    // runs this west of UTC, where a UTC-midnight parse read 67 a day early).
    expect(ageOnDate("1960-01-01", new Date(2026, 11, 31))).toBe(66);
    expect(ageOnDate("1960-01-01", new Date(2027, 0, 1))).toBe(67);
  });
});
