/** Roth and brokerage basis at the Tax Buckets retirement transition. */
import { describe, expect, it } from "vitest";
import {
  NO_ROTH_BASIS,
  transitionCostBasis,
  transitionRothBasis,
} from "@/lib/pure/accounts/tax-buckets/transition-basis";

const meta = {
  year: 2026,
  contributionBasis: 20_000,
  conversionBasis: 10_000,
  latestConversionYear: 2025,
  conversionLayers: [{ year: 2025, amount: 10_000 }],
  isSeeded: false,
  updatedAt: new Date("2026-03-01T12:00:00Z"),
};

describe("transitionRothBasis", () => {
  it("reads the engine's remaining basis when it has one", () => {
    expect(
      transitionRothBasis(
        meta,
        {
          contributionBasisRemaining: 25_000,
          conversionBasisRemaining: 8_000,
          conversionLayers: [{ year: 2025, amount: 8_000 }],
        },
        new Map([[2027, 5_000]]),
        2030,
      ),
    ).toEqual({
      contributionBasis: 25_000,
      conversionBasis: 8_000,
      conversionLayers: [{ year: 2025, amount: 8_000 }],
    });
  });

  it("without it, adds each Roth contribution from the row's year through the transition", () => {
    const contributions = new Map([
      [2025, 1_000],
      [2026, 2_000],
      [2030, 3_000],
      [2031, 4_000],
    ]);
    expect(transitionRothBasis(meta, {}, contributions, 2030)).toEqual({
      contributionBasis: 25_000,
      conversionBasis: 10_000,
      conversionLayers: [{ year: 2025, amount: 10_000 }],
    });
  });

  describe("conversion layers", () => {
    const ladder = {
      ...meta,
      conversionBasis: 20_000,
      conversionLayers: [
        { year: 2022, amount: 10_000 },
        { year: 2025, amount: 10_000 },
      ],
    };

    it("as stored when the engine has no figure", () => {
      expect(
        transitionRothBasis(ladder, {}, undefined, 2030).conversionLayers,
      ).toEqual(ladder.conversionLayers);
    });

    it("the engine's, each conversion in its own year, not the transition year's", () => {
      const engineLayers = [
        { year: 2025, amount: 4_000 },
        { year: 2027, amount: 6_000 },
        { year: 2028, amount: 8_000 },
      ];
      expect(
        transitionRothBasis(
          ladder,
          {
            contributionBasisRemaining: 0,
            conversionBasisRemaining: 18_000,
            conversionLayers: engineLayers,
          },
          undefined,
          2030,
        ),
      ).toEqual({
        contributionBasis: 0,
        conversionBasis: 18_000,
        conversionLayers: engineLayers,
      });
    });
  });

  it("with no stored row and no engine figure, has no basis", () => {
    expect(transitionRothBasis(null, {}, undefined, 2030)).toEqual(
      NO_ROTH_BASIS,
    );
  });
});

describe("transitionCostBasis", () => {
  it("reads the engine's basis when it has one", () => {
    expect(transitionCostBasis(40_000, 52_000, undefined, 2026, 2030)).toBe(
      52_000,
    );
  });

  it("without it, adds each contribution from this year through the transition", () => {
    const contributions = new Map([
      [2025, 1_000],
      [2026, 2_000],
      [2030, 3_000],
      [2031, 4_000],
    ]);
    expect(
      transitionCostBasis(40_000, undefined, contributions, 2026, 2030),
    ).toBe(45_000);
  });
});
