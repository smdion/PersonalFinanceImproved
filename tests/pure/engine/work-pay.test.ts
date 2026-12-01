/** yearWorkPay: a split retirement year's work months, worked by hand. */
import { describe, expect, it } from "vitest";
import { yearWorkPay } from "@/lib/pure/engine/projection-year-handlers/work-pay";

/** A retirement year whose salary is 100,000, in the plan whole, spending
 *  `spendingShare` of it; a flat 10% with no brackets. */
const run = (spendingShare: number) =>
  yearWorkPay(
    { input: { filingStatus: "MFJ" } } as never,
    { balances: { afterTax: 0, afterTaxBasis: 0 } } as never,
    {
      setup: { planShare: 1, spendingShare, effectiveSalary: 100_000 },
      taxRates: {
        traditionalFallbackRate: 0.1,
        roth: 0,
        hsa: 0,
        brokerage: 0.15,
      },
      tables: {
        grownTaxBrackets: undefined,
        grownStandardDeduction: undefined,
        grownLtcgBrackets: {},
      },
    } as never,
  );

describe("yearWorkPay", () => {
  // Six work months (spending 6/12): 100,000 × 6/12 = 50,000 of pay; no
  // pre-tax saving, so 50,000 of wages; alone they owe 10%: 5,000.
  it("six work months are paid half the salary, and their wages owe 10% alone", () => {
    expect(run(0.5)).toEqual({
      gross: 50_000,
      wages: 50_000,
      taxOnWages: 5_000,
    });
  });

  // A whole retired year has no work months: no pay, no wages, no tax.
  it("a whole retired year has no pay", () => {
    expect(run(1)).toEqual({ gross: 0, wages: 0, taxOnWages: 0 });
  });
});
