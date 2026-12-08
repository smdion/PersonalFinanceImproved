/**
 * A part year's income as the whole tax year later years read
 * (`whole-tax-year.ts`). Self-derived; the engine's figures are
 * answer-keyed in `answer-key-behaviors.test.ts` (engine/D2-retired-irmaa-lookback).
 */
import { describe, expect, it } from "vitest";
import { wholeTaxYear } from "@/lib/pure/engine/projection-year-handlers/whole-tax-year";
import type { YearIncome } from "@/lib/pure/tax/year-income";

const income = (changes: Partial<YearIncome> = {}): YearIncome => ({
  wages: 0,
  traditionalDraws: 0,
  rothConversions: 0,
  rothTaxableGrowth: 0,
  realizedGains: 0,
  socialSecurity: { gross: 0, taxable: 0 },
  ...changes,
});

const NO_RMD = { rmdAdded: 0, portfolioRmd: 0, saleGains: 0 };
const QUARTER = { share: 0.25, ...NO_RMD };

describe("wholeTaxYear", () => {
  it("a whole year is read as it is", () => {
    const year = income({ traditionalDraws: 50_000 });
    expect(wholeTaxYear(year, { share: 1, ...NO_RMD }, "MFJ")).toBe(year);
  });

  it("draws and gains are rates a year; a conversion and the wages stay as they are", () => {
    // A quarter of a year: 20,000 ÷ 0.25 = 80,000; 1,000 → 4,000; 500 → 2,000.
    const whole = wholeTaxYear(
      income({
        wages: 70_000,
        traditionalDraws: 20_000,
        realizedGains: 1_000,
        rothTaxableGrowth: 500,
        rothConversions: 30_000,
      }),
      QUARTER,
      "MFJ",
    );
    expect(whole).toMatchObject({
      wages: 70_000,
      traditionalDraws: 80_000,
      realizedGains: 4_000,
      rothTaxableGrowth: 2_000,
      rothConversions: 30_000,
    });
  });

  it("a conversion's tax sale's gains are whole, like the conversion: the draw's gains are a rate", () => {
    // A quarter: the draw's 1,000 of gains → 4,000; the sale's 3,000 stays.
    const year = income({ realizedGains: 4_000, rothConversions: 30_000 });
    const part = { ...QUARTER, saleGains: 3_000 };
    expect(wholeTaxYear(year, part, "MFJ")?.realizedGains).toBe(7_000);
  });

  it("an RMD is whole: the routed part is a rate, the draw never less than drawn", () => {
    // Routed 20,000 + RMD top-up 30,000: max(20,000 ÷ 0.25, 50,000) = 80,000.
    // Routed 5,000 + RMD top-up 45,000: max(20,000, 50,000) = 50,000.
    const drawn = income({ traditionalDraws: 50_000 });
    const read = (rmdAdded: number) =>
      wholeTaxYear(drawn, { ...QUARTER, rmdAdded }, "MFJ")?.traditionalDraws;
    expect([read(30_000), read(45_000)]).toEqual([80_000, 50_000]);
  });

  it("a Portfolio part's RMD beside the draw is whole, on top of the draw's rate", () => {
    // Routed 20,000 and a Portfolio RMD of 5,000: 20,000 ÷ 0.25 + 5,000 = 85,000,
    // never max(80,000, 25,000), which drops the Portfolio RMD.
    const year = income({ traditionalDraws: 25_000 });
    const part = { ...QUARTER, portfolioRmd: 5_000 };
    expect(wholeTaxYear(year, part, "MFJ")?.traditionalDraws).toBe(85_000);
  });

  it("a working year's RMD is whole, not a rate: all of it was added past a draw of 0", () => {
    // Half a year, no spending drawn, an RMD of 10,000: max(0 ÷ 0.5, 10,000) = 10,000.
    const year = income({ wages: 60_000, traditionalDraws: 10_000 });
    const part = { share: 0.5, ...NO_RMD, rmdAdded: 10_000 };
    expect(wholeTaxYear(year, part, "MFJ")?.traditionalDraws).toBe(10_000);
  });

  it("taxable Social Security is re-derived on the whole year's income", () => {
    // Gross 6,000 → 24,000; draws 6,000 → 24,000. Provisional income
    // 24,000 + 12,000 = 36,000, 4,000 over MFJ's 32,000: 50% of it, 2,000
    // (the quarter's own, 9,000 provisional, was 0, and 0 ÷ 0.25 is 0).
    const whole = wholeTaxYear(
      income({
        traditionalDraws: 6_000,
        socialSecurity: { gross: 6_000, taxable: 0 },
      }),
      QUARTER,
      "MFJ",
    );
    expect(whole?.socialSecurity).toEqual({ gross: 24_000, taxable: 2_000 });
  });

  it("with no filing status, taxable Social Security is a rate a year too", () => {
    const whole = wholeTaxYear(
      income({ socialSecurity: { gross: 6_000, taxable: 1_000 } }),
      QUARTER,
      undefined,
    );
    expect(whole?.socialSecurity).toEqual({ gross: 24_000, taxable: 4_000 });
  });

  it("a year with no months in the plan has no whole year: none", () => {
    const year = income({ traditionalDraws: 41_493.78 });
    expect(wholeTaxYear(year, { share: 0, ...NO_RMD }, "MFJ")).toBeUndefined();
  });

  it("a worked year with no months in the plan is its wages, a whole year's already", () => {
    const year = income({ wages: 300_000 });
    expect(wholeTaxYear(year, { share: 0, ...NO_RMD }, "MFJ")).toBe(year);
  });
});
