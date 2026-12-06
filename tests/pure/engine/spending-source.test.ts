import { describe, expect, it } from "vitest";
import { spendingSourceOf } from "@/lib/pure/engine/projection-year-handlers/spending-source";

/** A year's source with retirement in 2040 and figures typed for `typed`. */
const sourceOf = (year: number, typed: number[], { rateSeeded = false } = {}) =>
  spendingSourceOf(
    {
      input: {
        retirementYear: 2040,
        rateSeededDecumulationYear1: rateSeeded,
      },
      budgetOverrideMap: new Map(typed.map((y) => [y, 1000])),
    },
    { spendingState: { decumulationYearCount: Math.max(0, year - 2040) } },
    year,
    year < 2040,
  );

describe("where a year's spending comes from", () => {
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

  it("is the rate in a Rate-Seeded retirement until a later year's figure", () => {
    const rate = { rateSeeded: true };
    expect(sourceOf(2040, [2040], rate)).toBe("rate");
    expect(sourceOf(2042, [2040], rate)).toBe("rate");
    expect(sourceOf(2043, [2043], rate)).toBe("typed");
    expect(sourceOf(2044, [2043], rate)).toBe("carried");
  });
});
