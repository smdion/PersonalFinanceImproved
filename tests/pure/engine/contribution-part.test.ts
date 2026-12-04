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
  heldThisPart,
  partOverLimit,
  partYearCut,
} from "@/lib/pure/engine/contribution-projection";

describe("partOverLimit, money over the limit in the year's part (decision C4)", () => {
  // A 401(k) row configured at 36,000 a year against a 24,500 limit.
  it("a whole year: 36,000 − 24,500 = 11,500", () => {
    const [over] = partOverLimit(
      [{}],
      { year: 2028, proRate: 1 },
      [36_000],
      [heldThisPart(24_500, 1, 0)],
    );
    cents(over ?? Number.NaN, 11_500);
  });

  it("year 0 by checks, 10 of 26 paid: 36,000 × 16/26 = 22,153.85 still to come, the 401(k) holds 24,500 − 36,000 × 10/26 = 10,653.85, so 11,500", () => {
    const share = 16 / 26;
    const left = 24_500 - (36_000 * 10) / 26;
    const [over] = partOverLimit(
      [{ partYear: { 2026: { share, left } } }],
      { year: 2026, proRate: 0.6 },
      [36_000],
      // The cut leaves the part holding its `left`.
      [heldThisPart(24_500, 0.6, 24_500 * 0.6 - left)],
    );
    cents(over ?? Number.NaN, 11_500);
  });

  it("year 0 by checks, 20 of 26 paid: the limit is used up (36,000 × 20/26 = 27,692.31), so all of 36,000 × 6/26 = 8,307.69 overflows", () => {
    const [over] = partOverLimit(
      [{ partYear: { 2026: { share: 6 / 26, left: 0 } } }],
      { year: 2026, proRate: 0.25 },
      [36_000],
      [heldThisPart(24_500, 0.25, 24_500 * 0.25)],
    );
    cents(over ?? Number.NaN, 8_307.69);
  });

  it("a split year's nine work months with no schedule: 40,000 × 9/12 = 30,000, the 401(k) holds 23,500, so 6,500", () => {
    const [over] = partOverLimit(
      [{}],
      { year: 2027, proRate: 0.75 },
      [40_000],
      [heldThisPart(23_500, 0.75, -5_875)],
    );
    cents(over ?? Number.NaN, 6_500);
  });

  it("a row under its limit overflows nothing in a part year", () => {
    const [over] = partOverLimit(
      [{ partYear: { 2026: { share: 0.5 } } }],
      { year: 2026, proRate: 0.75 },
      [10_000],
      [heldThisPart(10_000, 0.75, 10_000 * 0.25)],
    );
    expect(over).toBe(0);
  });
});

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
  const spec = {
    baseAnnual: 23_500,
    configured: { value: 40_000, baseAnnual: 40_000 },
  };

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
  const part = { year: 2027, proRate: 0.75 };
  it("nine work months of 40,800 configured put in 30,600, held to the grown 23,970 limit: 17,977.50 − 23,970 = −5,992.50", () => {
    const [cut] = cutsInYearMoney([{}], part, [
      { cappedAnnual: 23_970, annual: 40_800 },
    ]);
    cents(cut ?? Number.NaN, -5_992.5);
  });

  // A row whose configured money outgrew its cap by more than in year 0 (a
  // catch-up started, say): 48,000 configured, 27,000 capped, half the year's
  // checks. The part holds min(27,000, 48,000 × 0.5) = 24,000, under the
  // limit, so nothing overflows (partOverLimit: 24,000 − 24,000).
  it("half the checks of 48,000 configured, 27,000 capped: the part holds 24,000 and overflows nothing", () => {
    const specs = [{ partYear: { 2027: { share: 0.5 } } }];
    const [cut] = cutsInYearMoney(specs, { year: 2027, proRate: 0.5 }, [
      { cappedAnnual: 27_000, annual: 48_000 },
    ]);
    const held = heldThisPart(27_000, 0.5, cut ?? Number.NaN);
    const [over] = partOverLimit(
      specs,
      { year: 2027, proRate: 0.5 },
      [48_000],
      [held],
    );
    cents({ held, over: over ?? Number.NaN }, { held: 24_000, over: 0 });
  });
});

describe("basisCuts, in the year's capped money", () => {
  const specs = [
    {
      category: "hsa" as const,
      baseAnnual: 23_500,
      configured: { value: 40_000, baseAnnual: 40_000 },
    },
  ];

  it("a split year's cut, sized on year 0's money, is resized on the year's: −5,992.50", () => {
    const part = contributionPart(1, { year: 2027, workShare: 0.75 }, 1);
    const cuts = basisCuts(specs, 1, part);
    cents(cuts.specCuts[0] ?? Number.NaN, -5_875);
    const inYear = cuts.inYearMoney([{ cappedAnnual: 23_970, annual: 40_800 }]);
    cents(inYear.specCuts[0] ?? Number.NaN, -5_992.5);
    cents(inYear.lateYearCut.hsa, -5_992.5);
  });

  it("year 0's cuts are sized in its own money: the same cuts", () => {
    const part = contributionPart(0, { year: 2026, workShare: 0 }, 0.75);
    const cuts = basisCuts(specs, 0, part);
    expect(
      cuts.inYearMoney([{ cappedAnnual: 99_999, annual: 99_999 }]).specCuts,
    ).toBe(cuts.specCuts);
  });

  it("a whole year has no part: the same zero cuts, whatever the year's money", () => {
    const part = contributionPart(3, { year: 2029, workShare: 0 }, 0.75);
    const cuts = basisCuts(specs, 3, part);
    expect(cuts.inYearMoney([]).specCuts).toBe(cuts.specCuts);
    expect(cuts.specCuts).toEqual([0]);
  });
});
