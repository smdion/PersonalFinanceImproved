import { describe, it, expect } from "vitest";
import {
  conversionIncome,
  largestFitting,
} from "@/lib/pure/engine/conversion-income";

const traditional20k = {
  totalTraditionalWithdrawal: 20_000,
  rothTaxableGrowth: 0,
  brokerageGainsPortion: 0,
};

/** MFJ, $40,000 of benefits, $20,000 of Traditional draws: provisional
 *  income 40,000, taxable 4,000 (Pub 915 Worksheet 1; tiers 32,000/44,000). */
const mfj = conversionIncome({
  socialSecurity: { gross: 40_000, taxable: 4_000 },
  wages: 0,
  ...traditional20k,
  filingStatus: "MFJ",
});

describe("conversionIncome", () => {
  it("a conversion makes more of the benefits taxable: 20,000 adds 15,600 of them", () => {
    // Provisional 60,000: 6,000 + 85% × 16,000 = 19,600 taxable.
    expect(mfj.taxableSS(20_000)).toBe(19_600);
    expect(mfj.added(20_000)).toBe(35_600);
    expect(mfj.taxableSS(0)).toBe(4_000);
  });

  it("the largest whole-cent conversion within an income: 35,600 holds 20,000", () => {
    // Past provisional 44,000 each dollar adds 1.85, so 20,000.01 adds 35,600.02.
    expect(mfj.within(35_600)).toBe(20_000);
    expect(mfj.within(35_600.01)).toBe(20_000);
    expect(mfj.within(0)).toBe(0);
    expect(mfj.within(-5)).toBe(0);
    expect(mfj.within(Infinity)).toBe(Infinity);
  });

  it("the whole-cent search: the largest cent up to the top that fits, 0 when none does", () => {
    // 1.41² = 1.9881 fits under 2; 1.42² = 2.0164 doesn't.
    expect(largestFitting(10, (a) => a * a <= 2)).toBe(1.41);
    expect(largestFitting(1.2, (a) => a * a <= 2)).toBe(1.2);
    expect(largestFitting(10, () => false)).toBe(0);
  });

  it("past the 85% cap a conversion adds only itself", () => {
    // 85% × 40,000 = 34,000 is reached at provisional 44,000 + 28,000 / 0.85.
    expect(mfj.added(200_000)).toBe(200_000 + 30_000);
    expect(mfj.within(230_000)).toBe(200_000);
  });

  it("with a filing status every share is the rule's, whatever share it was handed", () => {
    const handedTooMuch = conversionIncome({
      socialSecurity: { gross: 40_000, taxable: 40_000 },
      wages: 0,
      ...traditional20k,
      filingStatus: "MFJ",
    });
    expect(handedTooMuch.taxableSS(0)).toBe(4_000);
    expect(handedTooMuch.taxableSS(200_000)).toBe(34_000);
  });

  it("with no benefits or no filing status the priced share stands", () => {
    for (const year of [
      {
        socialSecurity: { gross: 0, taxable: 0 },
        filingStatus: "MFJ" as const,
      },
      {
        socialSecurity: { gross: 40_000, taxable: 4_000 },
        filingStatus: null,
      },
    ]) {
      const income = conversionIncome({
        ...year,
        wages: 0,
        ...traditional20k,
      });
      expect(income.added(12_345.67)).toBe(12_345.67);
      expect(income.within(12_345.67)).toBe(12_345.67);
      expect(income.taxableSS(50_000)).toBe(year.socialSecurity.taxable);
    }
  });
});
