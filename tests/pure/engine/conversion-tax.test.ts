import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  conversionSaleGains,
  conversionTaxPaid,
  largestUnder,
  unroundedConversionTax,
  type ConversionTaxTerms,
} from "@/lib/pure/engine/conversion-tax";
import { settledSaleTax } from "@/lib/pure/engine/projection-year-handlers/conversion-year-reprice";
import { roundToCents } from "@/lib/utils/math";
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
/** A conversion's tax as the engine records it: the unrounded difference, rounded once. */
const roundedTax = (...args: Parameters<typeof unroundedConversionTax>) =>
  roundToCents(unroundedConversionTax(...args));
const paidFor = (
  income: number,
  conversion: number,
  cash: number,
  t: Parameters<typeof conversionTaxPaid>[3] = tables,
  rule: ConversionIncome = noBenefits,
) => conversionTaxPaid(income, conversion, cash, t, rule);

/** The paid conversion is the largest whole cent: its exact tax fits the
 *  cash's whole cents and one cent more doesn't (or the conversion is whole). */
function expectLargest(
  income: number,
  conversion: number,
  cash: number,
  t: Parameters<typeof conversionTaxPaid>[3] = tables,
  rule: ConversionIncome = noBenefits,
) {
  const r = paidFor(income, conversion, cash, t, rule);
  const exactTax = (c: number) =>
    unroundedConversionTax(income, rule.added(c), t);
  const wholeCents = Math.floor(cash * 100 + 1e-6) / 100;
  expect(r.tax).toBeLessThanOrEqual(cash);
  expect(r.tax).toBe(roundedTax(income, rule.added(r.conversion), t));
  expect(exactTax(r.conversion)).toBeLessThanOrEqual(wholeCents + 1e-6);
  const oneCentMore = Math.round(r.conversion * 100 + 1) / 100;
  if (oneCentMore <= conversion)
    expect(exactTax(oneCentMore)).toBeGreaterThan(wholeCents);
  return r;
}

describe("unroundedConversionTax", () => {
  it("is the difference of the unrounded year taxes, rounded once", () => {
    // 12% band: 50,000.04 owes 3,670.5048 and 50,000.08 owes 3,670.5096,
    // so 0.04 converted adds 0.0048: 0.00 (rounding each tax first read 0.01).
    expect(roundedTax(50_000.04, 0.04, tables)).toBe(0);
  });
});

describe("conversionTaxPaid (CV1)", () => {
  it("keeps the whole conversion and its tax when the cash covers it", () => {
    const tax = roundedTax(50_000, 10_000, tables);
    expect(paidFor(50_000, 10_000, tax)).toEqual({
      conversion: 10_000,
      tax,
      saleGains: 0,
    });
  });

  it("is the largest cent whose exact tax the cash pays, in the band the year sits in", () => {
    // Income 50,000 sits in the 12% band (tax without 3,670.50): $1 pays
    // 0.12 × c ≤ 1.00, so c ≤ 8.333…: 8.33 (0.9996, paid as 1.00); 8.34
    // costs 1.0008, more than the cash.
    expect(paidFor(50_000, 46_175, 1)).toEqual({
      conversion: 8.33,
      tax: 1,
      saleGains: 0,
    });
  });

  it("with no cash, converts only what is untaxed", () => {
    // 12%: even 0.01 costs 0.0012, more than no cash.
    expect(paidFor(50_000, 46_175, 0)).toEqual({
      conversion: 0,
      tax: 0,
      saleGains: 0,
    });
    // Income 10,000: the 6,550 up to 16,550 is untaxed, then 10%.
    const r = expectLargest(10_000, 100_000, 0);
    expect(r.conversion).toBe(6_550);
  });

  it("solves across bands: the 0% band, then 10%", () => {
    const r = expectLargest(10_000, 100_000, 500);
    expect(r.conversion).toBeGreaterThanOrEqual(11_550);
    expect(r.conversion).toBeLessThan(11_550.06);
  });

  it("pays from the cash's whole cents, so the tax charged never passes it", () => {
    // 12%: 0.9999 of cash covers 8.33's exact 0.9996, but that is charged
    // as 1.00; the cash's whole cents, 0.99, convert 8.25 (0.99).
    expect(paidFor(50_000, 46_175, 0.9999)).toEqual({
      conversion: 8.25,
      tax: 0.99,
      saleGains: 0,
    });
  });

  it("never exceeds the conversion it shrinks", () => {
    expect(paidFor(50_000, 5, 1_000).conversion).toBe(5);
  });

  it("scales by the tax multiplier", () => {
    // 1.5 × 12%: 18¢ a dollar over a tax without of 5,505.75; $9 pays
    // c ≤ 9 ÷ 0.18 = 50: 50.00.
    const t = { ...tables, taxMultiplier: 1.5 };
    expect(paidFor(50_000, 46_175, 9, t)).toEqual({
      conversion: 50,
      tax: 9,
      saleGains: 0,
    });
  });

  it("keeps the effective-rate ceiling's tax as the engine prices it", () => {
    // A multiplier of 10 pushes the schedule past MAX_EFFECTIVE_TAX_RATE
    // (50%): every converted dollar costs 50¢, so $100 pays $200.
    const t = { ...tables, taxMultiplier: 10 };
    const r = expectLargest(50_000, 46_175, 100, t);
    expect(r).toEqual({ conversion: 200, tax: 100, saleGains: 0 });
  });

  it("is the largest payable cent for any start, cash and multiplier", () => {
    for (const taxMultiplier of [1, 0.02, 1.37]) {
      const t = { ...tables, taxMultiplier };
      for (const income of [0, 12_345.67, 33_725, 96_174.99, 250_000]) {
        for (const cash of [0, 0.01, 0.9999, 1, 333.3349, 333.33, 12_000]) {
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
    expect(whole.tax).toBe(roundedTax(income, 35_600, tables));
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

/** Tax terms as the engine builds them (`conversionTaxOnTop`): the sale settles
 *  (`settledSaleTax`) on its ordinary tax plus a flat 15% on its gains. */
function termsAt(gainShare: number): ConversionTaxTerms {
  const saleGainsOf = (sold: number) => roundToCents(sold * gainShare);
  return {
    saleGainsOf,
    tax: (_conversion, withSale) =>
      settledSaleTax(withSale(0).exactOrdinaryTax, (sold) => {
        const gains = saleGainsOf(sold);
        return withSale(gains).exactOrdinaryTax + 0.15 * gains;
      }),
  };
}

describe("conversionSaleGains", () => {
  it("never falls as the conversion rises, as largestUnder's searches read it", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 120_000 }),
        fc.integer({ min: 0, max: 60_000 }),
        fc.double({ min: 0, max: 3, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.integer({ min: 0, max: 20_000_000 }),
        fc.integer({ min: 1, max: 2_000_000 }),
        (traditional, benefits, taxMultiplier, gainShare, cents, more) => {
          const income = incomeWith(benefits, traditional);
          const gainsAt = conversionSaleGains(
            traditional + income.taxableSS(0),
            { ...tables, taxMultiplier, taxTerms: termsAt(gainShare) },
            income,
          );
          if (!gainsAt) throw new Error("tax terms name a sale");
          const lower = gainsAt(cents / 100);
          expect(gainsAt((cents + more) / 100)).toBeGreaterThanOrEqual(lower);
        },
      ),
    );
  });
});
