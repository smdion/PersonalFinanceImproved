/**
 * stackedDrawCost: one draw's cost on top of the year's wages, for the gap
 * year, the solver's estimate and the retirement year's settlement. Figures
 * worked by hand beside each case.
 */
import { describe, expect, it } from "vitest";
import { NO_INCOME_BESIDE, stackedDrawCost } from "@/lib/pure/engine/draw-cost";
import {
  computeTaxFromSlots,
  type WithholdingBracket,
} from "@/lib/pure/engine/tax-estimation";

/** A Traditional draw of `draw` priced with `besideDraw` of other ordinary
 *  income: brackets when given, else a flat 10%. */
const priceDraw =
  (draw: number, taxBrackets?: WithholdingBracket[]) => (besideDraw: number) =>
    computeTaxFromSlots({
      slots: [],
      totalTraditionalWithdrawal: draw,
      totalRothWithdrawal: 0,
      taxableSS: besideDraw,
      balances: { afterTax: 0, afterTaxBasis: 0 },
      taxRates: {
        traditionalFallbackRate: 0.1,
        roth: 0,
        hsa: 0,
        brokerage: 0.15,
        taxBrackets,
        ltcgBrackets: {},
      },
      filingStatus: "MFJ",
      rothTaxableGrowth: 0,
      penaltyCost: 0,
    });

describe("stackedDrawCost", () => {
  // 10% to 60,000, then 30%. Pay 50,000 owes 5,000 alone; with the
  // 43,103.45 draw the year owes 6,000 + 30% × 33,103.45 = 15,931.04, so
  // the draw adds 15,931.04 − 5,000 = 10,931.04 (alone it would owe 4,310.35).
  it("the draw pays the year's tax less what the wages owe alone", () => {
    const brackets = [
      { threshold: 0, baseWithholding: 0, rate: 0.1 },
      { threshold: 60_000, baseWithholding: 6_000, rate: 0.3 },
    ];
    const cost = stackedDrawCost({
      price: priceDraw(43_103.45, brackets),
      pay: { wages: 50_000, portfolioRmd: 0, taxAlone: 5_000 },
      ssIncome: 0,
      firstTaxableSS: 0,
      filingStatus: "MFJ",
      ssSurplus: 0,
    });
    expect(cost.taxCost).toBe(10_931.04);
    expect(cost.netCost).toBe(10_931.04);
  });

  // 20,000 of benefits, MFJ, a 10,000 draw at a flat 10%. Alone the draw
  // leaves provisional income at 10,000 + 10,000 = 20,000, under 32,000:
  // no benefit is taxed, and the draw owes 1,000. With 30,000 of wages it
  // is 50,000: 50% of the 12,000 to 44,000 is 6,000, plus 85% of the 6,000
  // above it, 5,100, so 11,100 is taxable. The year owes 10% × (10,000 +
  // 30,000 + 11,100) = 5,110, less the wages' own 3,000: 2,110.
  it("the wages under the draw count in the benefits' provisional income", () => {
    const run = (pay: typeof NO_INCOME_BESIDE) =>
      stackedDrawCost({
        price: priceDraw(10_000),
        pay,
        ssIncome: 20_000,
        firstTaxableSS: 0,
        filingStatus: "MFJ",
        ssSurplus: 400,
      });
    const stacked = run({ wages: 30_000, portfolioRmd: 0, taxAlone: 3_000 });
    expect([stacked.taxableSS, stacked.taxCost]).toEqual([11_100, 2_110]);
    // No wages: the draw's own 1,000, the 400 surplus credited against it.
    const alone = run(NO_INCOME_BESIDE);
    expect([alone.taxableSS, alone.taxCost, alone.netCost]).toEqual([
      0, 1_000, 600,
    ]);
  });
});
