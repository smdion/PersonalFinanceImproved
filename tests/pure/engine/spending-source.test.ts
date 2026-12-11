import { describe, expect, it } from "vitest";
import { spendingSourceOf } from "@/lib/pure/engine/projection-year-handlers/spending-source";

/** A year's source with retirement in 2040, a projection starting in `year0` (2026), spending
 *  seeded in its first retirement year, and figures typed for `typed`. */
const factsOf = (
  year: number,
  typed: number[],
  { rateSeeded = false, year0 = 2026 } = {},
) =>
  spendingSourceOf(
    {
      input: {
        asOfDate: new Date(year0, 5, 1),
        rateSeededDecumulationYear1: rateSeeded,
      },
      budgetOverrideMap: new Map(typed.map((y) => [y, 1000])),
    },
    year < 2040 ? null : Math.max(2040, year0),
    year,
  );
const sourceOf = (...args: Parameters<typeof factsOf>) =>
  factsOf(...args).spendingSource;

describe("where a year's spending comes from", () => {
  it("names the year a carried figure was typed for, the latest in its phase", () => {
    expect(factsOf(2035, [2028, 2030])).toEqual({
      spendingSource: "carried",
      carriedFromYear: 2030,
    });
    expect(factsOf(2029, [2028, 2030]).carriedFromYear).toBe(2028);
    expect(factsOf(2042, [2030, 2041])).toEqual({
      spendingSource: "carried",
      carriedFromYear: 2041,
    });
    expect(factsOf(2044, [2043], { rateSeeded: true }).carriedFromYear).toBe(
      2043,
    );
    expect(factsOf(2030, [2030])).toEqual({ spendingSource: "typed" });
    expect(factsOf(2030, [])).toEqual({ spendingSource: "budget" });
  });

  it("is the budget with nothing typed", () => {
    expect(sourceOf(2030, [])).toBe("budget");
    expect(sourceOf(2045, [])).toBe("budget");
  });

  it("is typed in its year, then carried through its phase", () => {
    expect(sourceOf(2030, [2030])).toBe("typed");
    expect(sourceOf(2035, [2030])).toBe("carried");
    expect(sourceOf(2040, [2030])).toBe("budget");
    expect(sourceOf(2042, [2041])).toBe("carried");
  });

  it("carries no figure typed for a year before the projection starts", () => {
    expect(sourceOf(2026, [2024])).toBe("budget");
    expect(sourceOf(2030, [2024])).toBe("budget");
    // A retired start: the projection's first year is its first retirement year.
    const retired = { year0: 2045 };
    expect(sourceOf(2046, [2042], retired)).toBe("budget");
    expect(sourceOf(2046, [2045], retired)).toBe("carried");
    expect(sourceOf(2045, [2045], retired)).toBe("typed");
  });

  it("is the rate in a Rate-Seeded retirement until a later year's figure", () => {
    const rate = { rateSeeded: true };
    expect(sourceOf(2040, [2040], rate)).toBe("rate");
    expect(sourceOf(2042, [2040], rate)).toBe("rate");
    expect(sourceOf(2043, [2043], rate)).toBe("typed");
    expect(sourceOf(2044, [2043], rate)).toBe("carried");
  });
});
