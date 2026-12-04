import { describe, expect, it } from "vitest";
import {
  proRatedPortfolioParts,
  slotPortfolioParts,
} from "@/lib/pure/engine/slot-portfolio-part";

describe("slotPortfolioParts", () => {
  it("reads Roth as stored and Traditional as the rest", () => {
    expect(
      slotPortfolioParts({
        portfolioContrib: 7000,
        portfolioRothContribution: 2500,
      }),
    ).toEqual({ roth: 2500, traditional: 4500 });
  });

  it("holds no Portfolio money on a slot routed without specs", () => {
    expect(slotPortfolioParts({})).toEqual({ roth: 0, traditional: 0 });
  });

  it("throws on a Portfolio total with no Roth part", () => {
    expect(() => slotPortfolioParts({ portfolioContrib: 100 })).toThrow();
  });
});

describe("proRatedPortfolioParts", () => {
  it("scales each tax part's Portfolio money, held within its tax part", () => {
    // Roth 6,000 × 0.5 = 3,000 fits Roth's 4,000; Traditional 2,000 × 0.5
    // = 1,000 is held to Traditional's 800.
    expect(
      proRatedPortfolioParts(
        {
          portfolioContrib: 8000,
          portfolioRothContribution: 6000,
          rothContrib: 4000,
          traditionalContrib: 800,
        },
        0.5,
      ),
    ).toEqual({ portfolioContrib: 3800, portfolioRothContribution: 3000 });
  });

  it("leaves a slot routed without specs alone", () => {
    expect(
      proRatedPortfolioParts({ rothContrib: 10, traditionalContrib: 10 }, 0.5),
    ).toEqual({});
  });
});
