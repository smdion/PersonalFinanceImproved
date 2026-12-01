/**
 * A part year's contribution share and cuts (contribution-projection.ts):
 * year 0's months left, and a split retirement year's work months (UD-02),
 * whose part is the year's start.
 */
import { describe, expect, it } from "vitest";
import { cents } from "../../fixtures/answer-key";
import {
  basisCuts,
  contributionPart,
  cutsInYearMoney,
  partYearCut,
} from "@/lib/pure/engine/contribution-projection";

describe("contributionPart", () => {
  it("year 0: its months left, the part the year's rest", () => {
    expect(contributionPart(0, { year: 2026, workShare: 0 }, 0.75)).toEqual({
      proRate: 0.75,
      part: { year: 2026, before: 0.25 },
    });
  });

  it("a split retirement year: its work months, the part the year's start", () => {
    expect(contributionPart(1, { year: 2027, workShare: 0.5 }, 0.75)).toEqual({
      proRate: 0.5,
      part: { year: 2027, before: 0 },
    });
  });

  it("any other year: the whole year, no part", () => {
    expect(contributionPart(3, { year: 2029, workShare: 0 }, 0.75)).toEqual({
      proRate: 1,
      part: null,
    });
  });
});

describe("partYearCut, an over-limit row with no job's schedule", () => {
  // Configured 40,000 a year against a 23,500 limit (baseAnnual is capped).
  const spec = { baseAnnual: 23_500, configuredAnnual: 40_000 };

  it("a split year's nine work months put in from January until the limit: min(23,500, 30,000)", () => {
    // 40,000 × 9/12 = 30,000 by the end of September, past the limit, so
    // 23,500; the cut is the months' 23,500 × 9/12 less that, −5,875.
    const cut = partYearCut(spec, 0.75, { year: 2027, before: 0 });
    cents({ cut, money: 23_500 * 0.75 - cut }, { cut: -5_875, money: 23_500 });
  });

  it("a split year's three work months stay under the limit: 40,000 × 3/12 = 10,000", () => {
    const cut = partYearCut(spec, 0.25, { year: 2027, before: 0 });
    cents(23_500 * 0.25 - cut, 10_000);
  });

  it("year 0's months left keep the late-year rule: 23,500 − 40,000 × 3/12 = 13,500", () => {
    const cut = partYearCut(spec, 0.75, { year: 2026, before: 0.25 });
    cents(23_500 * 0.75 - cut, 13_500);
  });
});

describe("cutsInYearMoney", () => {
  it("a cut sized on year 0's money is the same share of the year's capped money", () => {
    // −5,875 of 23,500 is −25%; the limit grown to 23,970 makes it −5,992.50.
    const [cut] = cutsInYearMoney([{ baseAnnual: 23_500 }], [-5_875], [23_970]);
    cents(cut ?? Number.NaN, -5_992.5);
  });
});

describe("basisCuts, in the year's capped money", () => {
  const specs = [
    { category: "hsa" as const, baseAnnual: 23_500, configuredAnnual: 40_000 },
  ];

  it("a split year's cut, sized on year 0's money, is restated in the year's: −5,992.50", () => {
    const part = contributionPart(1, { year: 2027, workShare: 0.75 }, 1);
    const cuts = basisCuts(specs, 1, part);
    cents(cuts.specCuts[0] ?? Number.NaN, -5_875);
    const inYear = cuts.inYearMoney([23_970]);
    cents(inYear.specCuts[0] ?? Number.NaN, -5_992.5);
    cents(inYear.lateYearCut.hsa, -5_992.5);
  });

  it("year 0's cuts are sized in its own money: the same cuts", () => {
    const part = contributionPart(0, { year: 2026, workShare: 0 }, 0.75);
    const cuts = basisCuts(specs, 0, part);
    expect(cuts.inYearMoney([99_999]).specCuts).toBe(cuts.specCuts);
  });

  it("a whole year has no part: the same zero cuts, whatever the year's money", () => {
    const part = contributionPart(3, { year: 2029, workShare: 0 }, 0.75);
    const cuts = basisCuts(specs, 3, part);
    expect(cuts.inYearMoney([]).specCuts).toBe(cuts.specCuts);
    expect(cuts.specCuts).toEqual([0]);
  });
});
