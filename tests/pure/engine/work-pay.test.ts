/** yearWorkPay: a split retirement year's work months, worked by hand. */
import { describe, expect, it } from "vitest";
import {
  yearWorkPay,
  type WorkMonthsSaving,
} from "@/lib/pure/engine/projection-year-handlers/work-pay";
import { makeAccumulationSlot } from "../fixtures/engine-fixtures";

/** Each earner's salary and work months, for a household that tracks each one's pay. */
type PerPerson = {
  workMonths: Record<number, number>;
  effectiveSalaryByPerson: Map<number, number>;
};

/** Year 0's months left (`planShare`) and each earner's months of it before their first day at
 *  work; a later year's is all of it. */
type YearZero = {
  planShare: number;
  firstYearJobStarts?: Record<number, number>;
};

/** A retirement year whose salary is 100,000, with `workShare` of it work
 *  months; a flat 10% with no brackets. */
const run = (
  workShare: number,
  saving: WorkMonthsSaving = { slots: [] },
  perPerson?: PerPerson,
  { planShare, firstYearJobStarts }: YearZero = { planShare: 1 },
) =>
  yearWorkPay(
    {
      input: {
        filingStatus: "MFJ",
        firstYearJobStarts,
        asOfDate: new Date(2026, 0, 1),
      },
      hasPerPersonSalary: perPerson !== undefined,
    } as never,
    { balances: { afterTax: 0, afterTaxBasis: 0 } } as never,
    {
      setup: {
        year: 2026,
        workShare,
        planShare,
        effectiveSalary: 100_000,
        effectiveSalaryByPerson: new Map<number, number>(),
        ...perPerson,
      },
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
      onRow: { workShare: 0.5, workPay: { total: 50_000 } },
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
      workShare: 0.5,
      workPay: { total: 40_000, byPerson: { 1: 30_000, 2: 10_000 } },
    });
  });

  // The months put 10,000 into a pre-tax 401(k), matched 5,000: the wages
  // leave the 10,000 out (W-2), 40,000, owing 4,000 alone. The row's totals
  // are the parts' credits: 6,000 + 4,000 put in, 5,000 matched.
  it("the work months' pre-tax saving comes off their wages", () => {
    const slots = [
      makeAccumulationSlot("401k", {
        employeeContrib: 10_000,
        traditionalContrib: 10_000,
        employerMatch: 5_000,
      }),
    ];
    const none = () => new Map<string, number>();
    const credits = {
      indContributions: new Map([
        ["a", 6_000],
        ["b", 4_000],
      ]),
      indMatch: new Map([["a", 5_000]]),
      indIntentional: none(),
      indOverflow: none(),
      indRamp: none(),
    };
    expect(run(0.5, { slots, credits })).toEqual({
      gross: 50_000,
      wages: 40_000,
      portfolioRmd: 0,
      taxAlone: 4_000,
      onRow: {
        workShare: 0.5,
        workPay: { total: 50_000 },
        workContributions: { employee: 10_000, employer: 5_000 },
      },
    });
  });

  // Work months that save nothing record no totals.
  it("work months that save nothing record no totals", () => {
    const none = () => new Map<string, number>();
    const credits = {
      indContributions: none(),
      indMatch: none(),
      indIntentional: none(),
      indOverflow: none(),
      indRamp: none(),
    };
    expect(run(0.5, { slots: [], credits }).onRow).toEqual({
      workShare: 0.5,
      workPay: { total: 50_000 },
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

  // As of April 1, year 0 has 9 months left, so 3 months before the plan.
  // Ann's 240,000 for 8 work months is 160,000, and Bo's 120,000 for 3 is
  // 30,000: 190,000 of pay. The tax year runs Ann's part over 11 months,
  // 160,000 × 11/8 = 220,000, and Bo's over 6, 30,000 × 6/3 = 60,000:
  // 280,000 of wages, owing 10% alone, 28,000. The row keeps the pay.
  it("a split year 0's wages run at each earner's own rate over the months before the plan", () => {
    const people = {
      workMonths: { 1: 8, 2: 3 },
      effectiveSalaryByPerson: new Map([
        [1, 240_000],
        [2, 120_000],
      ]),
    };
    const pay = run(8 / 12, undefined, people, { planShare: 0.75 });
    expect(pay).toMatchObject({ gross: 190_000, wages: 280_000 });
    expect(pay.taxAlone).toBeCloseTo(28_000, 2);
    expect(pay.onRow.workPay?.total).toBe(190_000);
  });

  // 300,000 for 8 work months is 200,000. A first job from February 1 (1
  // month into year 0) worked 2 of the 3 months before the plan:
  // 200,000 × 10/8 = 250,000.
  it("a split year 0 counts an earner's wages from their first day at work", () => {
    const one = {
      workMonths: { 1: 8 },
      effectiveSalaryByPerson: new Map([[1, 300_000]]),
    };
    const year0 = { planShare: 0.75, firstYearJobStarts: { 1: 1 } };
    expect(run(8 / 12, undefined, one, year0).wages).toBe(250_000);
  });

  // As of April 1, an earner at 120,000 whose job ends in March has 0 work
  // months: no pay in the plan, but January–March, 120,000 × 3/12 = 30,000,
  // are the year's wages, owing 10% alone, 3,000.
  it("a split year 0's earner with 0 work months counts their months before the plan", () => {
    const none = {
      workMonths: { 1: 0 },
      effectiveSalaryByPerson: new Map([[1, 120_000]]),
    };
    const pay = run(0, undefined, none, { planShare: 0.75 });
    expect(pay).toMatchObject({ gross: 0, wages: 30_000 });
    expect(pay.taxAlone).toBeCloseTo(3_000, 2);
  });

  // Year 0 (2026) is the retirement year and the household is paid
  // 100,000, but no job ends in it (no work months): the year is retired,
  // its pay left out, and the row says so. A job ending in it (work months,
  // 0 included), a later retirement year or no pay says nothing.
  it("year 0 as the retirement year, paid, with no job ending in it, has its pay left out", () => {
    const leftOut = (
      changes: { workMonths?: Record<number, number> },
      input: { retirementYear?: number; currentSalary?: number } = {},
    ) =>
      yearWorkPay(
        {
          input: {
            asOfDate: new Date(2026, 2, 7),
            retirementYear: 2026,
            currentSalary: 100_000,
            ...input,
          },
          hasPerPersonSalary: false,
        } as never,
        { balances: {} } as never,
        {
          setup: {
            year: 2026,
            workShare: 0,
            effectiveSalary: 100_000,
            ...changes,
          },
        } as never,
        { slots: [] },
      ).onRow;
    expect(leftOut({})).toEqual({ payLeftOut: true });
    expect(leftOut({ workMonths: { 1: 0 } })).toEqual({});
    expect(leftOut({}, { retirementYear: 2025 })).toEqual({});
    expect(leftOut({}, { currentSalary: 0 })).toEqual({});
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
