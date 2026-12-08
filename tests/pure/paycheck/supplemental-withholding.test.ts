import { describe, expect, it } from "vitest";
import { supplementalWithholding } from "@/lib/pure/paycheck/supplemental-withholding";

// Treas. Reg. 31.3402(g)-1(a)(2): supplemental pay over $1,000,000 in a year
// from one employer is withheld at the top rate; the rest at the flat rate.
const rates = {
  supplementalTaxRate: 0.22,
  supplementalMandatory: { rate: 0.37, threshold: 1_000_000 },
};

describe("supplementalWithholding", () => {
  it("withholds the flat rate on pay up to the threshold", () => {
    expect(supplementalWithholding(50_000, rates)).toBeCloseTo(11_000, 9);
    expect(supplementalWithholding(1_000_000, rates)).toBeCloseTo(220_000, 9);
  });

  it("withholds the mandatory rate on the part over it: 220,000 + 37% × 500,000", () => {
    expect(supplementalWithholding(1_500_000, rates)).toBeCloseTo(405_000, 9);
  });

  it("withholds the flat rate on all of it where the year keys no mandatory rate", () => {
    expect(
      supplementalWithholding(1_500_000, {
        ...rates,
        supplementalMandatory: null,
      }),
    ).toBeCloseTo(330_000, 9);
  });

  it("keeps the flat-rate figure byte for byte under the threshold", () => {
    expect(supplementalWithholding(12_345.67, rates)).toBe(12_345.67 * 0.22);
  });
});
