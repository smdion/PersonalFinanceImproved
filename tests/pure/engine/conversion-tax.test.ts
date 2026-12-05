import { describe, expect, it } from "vitest";
import {
  conversionTaxCost,
  conversionTaxPaid,
  largestUnder,
} from "@/lib/pure/engine/conversion-tax";
import {
  conversionIncome,
  type ConversionIncome,
} from "@/lib/pure/engine/conversion-income";
import { TEST_BRACKETS } from "../fixtures/engine-fixtures";

const tables = { taxBrackets: TEST_BRACKETS, taxMultiplier: 1 };
/** The conversion's income given `benefits` beside `traditional` (MFJ). */
const incomeWith = (benefits: number, traditional: number) =>
  conversionIncome({
    socialSecurity: { gross: benefits, taxable: 0 },
    wages: 0,
    totalTraditionalWithdrawal: traditional,
    rothTaxableGrowth: 0,
    brokerageGainsPortion: 0,
    filingStatus: "MFJ",
  });
const noBenefits = incomeWith(0, 0);
const paidFor = (
  income: number,
  conversion: number,
  cash: number,
  t: Parameters<typeof conversionTaxPaid>[3] = tables,
  rule: ConversionIncome = noBenefits,
) => conversionTaxPaid(income, conversion, cash, t, rule);

/** The paid conversion is the largest whole cent: its tax fits the cash and
 *  one cent more doesn't (or the conversion is whole). */
function expectLargest(
  income: number,
  conversion: number,
  cash: number,
  t: Parameters<typeof conversionTaxPaid>[3] = tables,
  rule: ConversionIncome = noBenefits,
) {
  const r = paidFor(income, conversion, cash, t, rule);
  const taxOf = (c: number) => conversionTaxCost(income, rule.added(c), t);
  expect(r.tax).toBeLessThanOrEqual(cash);
  expect(r.tax).toBe(taxOf(r.conversion));
  const oneCentMore = Math.round(r.conversion * 100 + 1) / 100;
  if (oneCentMore <= conversion)
    expect(taxOf(oneCentMore)).toBeGreaterThan(cash);
  return r;
}

describe("conversionTaxPaid (CV1)", () => {
  it("keeps the whole conversion and its tax when the cash covers it", () => {
    const tax = conversionTaxCost(50_000, 10_000, tables);
    expect(paidFor(50_000, 10_000, tax)).toEqual({
      conversion: 10_000,
      tax,
      saleGains: 0,
    });
  });

  it("is the largest cent whose rounded tax the cash pays, in the band the year sits in", () => {
    // Income 50,000 sits in the 12% band (tax without 3,670.50): $1 pays
    // 0.12 × c rounded to ≤ 1.00, so c < 1.005 ÷ 0.12 = 8.375: 8.37
    // (1.0044 → 1.00); 8.38 costs 1.0056 → 1.01.
    expect(paidFor(50_000, 46_175, 1)).toEqual({
      conversion: 8.37,
      tax: 1,
      saleGains: 0,
    });
  });

  it("with no cash, converts only what its rounded tax leaves at 0", () => {
    // 12%: 0.04 costs 0.0048 → 0.00; 0.05 costs 0.006 → 0.01.
    expect(paidFor(50_000, 46_175, 0)).toEqual({
      conversion: 0.04,
      tax: 0,
      saleGains: 0,
    });
    // Income 10,000: the 6,550 up to 16,550 is untaxed, then 10%.
    const r = expectLargest(10_000, 100_000, 0);
    expect(r.conversion).toBeGreaterThanOrEqual(6_550);
    expect(r.conversion).toBeLessThan(6_550.06);
  });

  it("solves across bands: the 0% band, then 10%", () => {
    const r = expectLargest(10_000, 100_000, 500);
    expect(r.conversion).toBeGreaterThanOrEqual(11_550);
    expect(r.conversion).toBeLessThan(11_550.06);
  });

  it("never exceeds the conversion it shrinks", () => {
    expect(paidFor(50_000, 5, 1_000).conversion).toBe(5);
  });

  it("scales by the tax multiplier", () => {
    // 1.5 × 12%: 18¢ a dollar over a tax without of 5,505.75; $9 pays
    // c < 9.005 ÷ 0.18 = 50.027…: 50.02 (9.0036 → 9.00).
    const t = { ...tables, taxMultiplier: 1.5 };
    expect(paidFor(50_000, 46_175, 9, t)).toEqual({
      conversion: 50.02,
      tax: 9,
      saleGains: 0,
    });
  });

  it("keeps the effective-rate ceiling's tax as the engine prices it", () => {
    // A multiplier of 10 pushes the schedule past MAX_EFFECTIVE_TAX_RATE
    // (50%): every converted dollar costs 50¢, so $100 pays $200 (and a
    // cent more only where its half cent rounds down).
    const t = { ...tables, taxMultiplier: 10 };
    const r = expectLargest(50_000, 46_175, 100, t);
    expect(r.tax).toBe(100);
    expect(r.conversion).toBeGreaterThanOrEqual(200);
    expect(r.conversion).toBeLessThanOrEqual(200.01);
  });

  it("is the largest payable cent for any start, cash and multiplier", () => {
    for (const taxMultiplier of [1, 0.02, 1.37]) {
      const t = { ...tables, taxMultiplier };
      for (const income of [0, 12_345.67, 33_725, 96_174.99, 250_000]) {
        for (const cash of [0, 0.01, 1, 333.33, 12_000]) {
          expectLargest(income, 500_000, cash, t);
        }
      }
    }
  });

  it("taxes the benefits a conversion makes taxable, and shrinks to the largest cent the cash pays with them", () => {
    // MFJ, $40,000 of benefits beside $20,000 of Traditional (4,000
    // taxable): each converted dollar past provisional 44,000 adds 1.85 of
    // income, so a short brokerage converts less than without benefits.
    const rule = incomeWith(40_000, 20_000);
    const income = 24_000;
    const whole = paidFor(income, 20_000, 1e9, tables, rule);
    expect(whole.tax).toBe(conversionTaxCost(income, 35_600, tables));
    const r = expectLargest(income, 20_000, 1_000, tables, rule);
    expect(r.conversion).toBeLessThan(
      paidFor(income, 20_000, 1_000).conversion,
    );
  });
});

describe("largestUnder", () => {
  /** The largest whole cent at most `upTo` whose measure is at most `limit`, cent by cent. */
  const byCents = (
    upTo: number,
    measure: (a: number) => number,
    limit: number,
  ) => {
    let cents = Math.round(upTo * 100);
    while (cents > 0 && measure(cents / 100) > limit) cents--;
    return measure(cents / 100) <= limit ? cents / 100 : 0;
  };
  // Rises 1, then 1.85, then 1.27 a dollar, with each figure rounded to the cent: a conversion,
  // the benefits it phases in, and a sale's gains on its tax.
  const kinked = (a: number) =>
    Math.round(
      100 * (a + 0.85 * Math.max(0, a - 300) - 0.58 * Math.max(0, a - 700)),
    ) / 100;

  it("matches the cent-by-cent answer across kinks and limits", () => {
    for (const limit of [0, 0.5, 299.99, 300, 512.34, 1_000, 1_087.77, 1_234])
      expect(largestUnder(1_000, kinked, limit)).toBe(
        byCents(1_000, kinked, limit),
      );
  });

  it("keeps the top when it fits, and gives 0 when nothing does", () => {
    expect(largestUnder(1_000, kinked, 5_000)).toBe(1_000);
    expect(largestUnder(1_000, (a) => a + 10, 5)).toBe(0);
  });
});
