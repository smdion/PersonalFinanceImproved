/** yearWorkPay: a split retirement year's work months, worked by hand. */
import { describe, expect, it } from "vitest";
import { yearWorkPay } from "@/lib/pure/engine/projection-year-handlers/work-pay";
import type { WorkMonthsSaving } from "@/lib/pure/engine/projection-year-handlers/year-start";
import { makeAccumulationSlot } from "../fixtures/engine-fixtures";

/** Each earner's salary and work months, for a household that tracks each one's pay. */
type PerPerson = {
  workMonths: Record<number, number>;
  effectiveSalaryByPerson: Map<number, number>;
};

/** A retirement year whose salary is 100,000, with `workShare` of it work
 *  months; a flat 10% with no brackets. */
const run = (
  workShare: number,
  saving: WorkMonthsSaving = { slots: [] },
  perPerson?: PerPerson,
) =>
  yearWorkPay(
    {
      input: { filingStatus: "MFJ" },
      hasPerPersonSalary: perPerson !== undefined,
    } as never,
    { balances: { afterTax: 0, afterTaxBasis: 0 } } as never,
    {
      setup: { workShare, effectiveSalary: 100_000, ...perPerson },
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
      portfolioRmd: 0,
      taxAlone: 5_000,
      onRow: { workPay: { total: 50_000 } },
    });
  });

  // Ann's 60,000 for 6 months is 30,000 and Bo's 40,000 for 3 is 10,000:
  // 40,000 of pay, and the row keeps each earner's part.
  it("each earner's own months are paid their own salary, and the row keeps each part", () => {
    const pay = run(0.5, undefined, {
      workMonths: { 1: 6, 2: 3 },
      effectiveSalaryByPerson: new Map([
        [1, 60_000],
        [2, 40_000],
      ]),
    });
    expect(pay.gross).toBe(40_000);
    expect(pay.onRow).toEqual({
      workPay: { total: 40_000, byPerson: { 1: 30_000, 2: 10_000 } },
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
      portfolioRmd: 0,
      taxAlone: 4_000,
      onRow: { workPay: { total: 50_000 }, workContributions: saved },
    });
  });

  // 3 months each of 33,333.33 and 33,333.34: 8,333.3325 + 8,333.335 =
  // 16,666.6675 of pay; the parts are cents that add to the row's total.
  it("each earner's part is in cents, and the parts add to the total", () => {
    const pay = run(0.25, undefined, {
      workMonths: { 1: 3, 2: 3 },
      effectiveSalaryByPerson: new Map([
        [1, 33_333.33],
        [2, 33_333.34],
      ]),
    });
    const workPay = pay.onRow.workPay!;
    expect(workPay.total).toBe(pay.gross);
    const cents = (amount: number) => Math.round(amount * 100);
    const parts = Object.values(workPay.byPerson!);
    expect(parts.every((part) => cents(part) / 100 === part)).toBe(true);
    expect(parts.reduce((sum, part) => sum + cents(part), 0)).toBe(
      cents(workPay.total),
    );
  });

  // A whole retired year has no work months: no pay, no wages, no tax.
  it("a whole retired year has no pay", () => {
    expect(run(0)).toEqual({
      gross: 0,
      wages: 0,
      portfolioRmd: 0,
      taxAlone: 0,
      onRow: {},
    });
  });
});
