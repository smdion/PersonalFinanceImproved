/** yearWorkPay: a split retirement year's work months, worked by hand. */
import { describe, expect, it } from "vitest";
import { yearWorkPay } from "@/lib/pure/engine/projection-year-handlers/work-pay";
import type { WorkMonthsSaving } from "@/lib/pure/engine/projection-year-handlers/year-start";
import { makeAccumulationSlot } from "../fixtures/engine-fixtures";

/** A retirement year whose salary is 100,000, with `workShare` of it work
 *  months; a flat 10% with no brackets. */
const run = (workShare: number, saving: WorkMonthsSaving = { slots: [] }) =>
  yearWorkPay(
    { input: { filingStatus: "MFJ" } } as never,
    { balances: { afterTax: 0, afterTaxBasis: 0 } } as never,
    {
      setup: { workShare, effectiveSalary: 100_000 },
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
    saving,
  );

describe("yearWorkPay", () => {
  // Six work months: 100,000 × 6/12 = 50,000 of pay; nothing saved, so
  // 50,000 of wages; alone they owe 10%: 5,000.
  it("six work months are paid half the salary, and their wages owe 10% alone", () => {
    expect(run(0.5)).toEqual({
      gross: 50_000,
      wages: 50_000,
      taxOnWages: 5_000,
      onRow: { workPay: 50_000 },
    });
  });

  // The months put 10,000 into a pre-tax 401(k), matched 5,000: the wages
  // leave the 10,000 out (W-2), 40,000, owing 4,000 alone.
  it("the work months' pre-tax saving comes off their wages", () => {
    const slots = [
      makeAccumulationSlot("401k", {
        employeeContrib: 10_000,
        traditionalContrib: 10_000,
        employerMatch: 5_000,
      }),
    ];
    const saved = { employee: 10_000, employer: 5_000 };
    expect(run(0.5, { slots, totals: saved })).toEqual({
      gross: 50_000,
      wages: 40_000,
      taxOnWages: 4_000,
      onRow: { workPay: 50_000, workContributions: saved },
    });
  });

  // A whole retired year has no work months: no pay, no wages, no tax.
  it("a whole retired year has no pay", () => {
    expect(run(0)).toEqual({
      gross: 0,
      wages: 0,
      taxOnWages: 0,
      onRow: {},
    });
  });
});
