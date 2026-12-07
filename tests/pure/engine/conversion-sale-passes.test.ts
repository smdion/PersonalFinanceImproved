import { describe, expect, it } from "vitest";
import {
  settledSaleTax,
  yearSaleSettler,
} from "@/lib/pure/engine/projection-year-handlers/conversion-year-reprice";
import { largestUnder } from "@/lib/pure/engine/conversion-tax";
import { roundToCents } from "@/lib/utils/math";

/** The settled sale pays its own tax to the cent, and one cent less doesn't. */
function expectSettled(start: number, exactAt: (sold: number) => number) {
  const tax = settledSaleTax(start, exactAt);
  const sold = roundToCents(tax);
  expect(roundToCents(exactAt(sold))).toBe(sold);
  expect(roundToCents(exactAt(sold - 0.01))).toBeGreaterThan(sold - 0.01);
  return tax;
}

describe("settledSaleTax", () => {
  it("settles on the least whole-cent sale that pays its own tax", () => {
    // $1,000 of ordinary tax, and 30% of each sold dollar back as tax: 1,000 / 0.7.
    expect(expectSettled(1000, (sold) => 1000 + 0.3 * sold)).toBeCloseTo(
      1000 / 0.7,
      1,
    );
  });

  it("settles a $1 billion gap at 55% a sold dollar", () => {
    expect(expectSettled(1e9, (sold) => 1e9 + 0.55 * sold)).toBeCloseTo(
      1e9 / 0.45,
      0,
    );
  });

  it("settles when a large tax multiplier makes a sold dollar add 96 cents of tax", () => {
    // A $9,600 gap at 96% a pass takes 274 passes, on 9,999.88 (the least cent whose tax,
    // 9,999.8848, rounds to no more than itself).
    expect(expectSettled(400, (sold) => 400 + 0.96 * sold)).toBeCloseTo(
      9999.8848,
      4,
    );
  });

  it("settles on the least paying sale when a larger sale pays its tax too", () => {
    // 95 cents a sold dollar up to $2,000, where the sale first pays its tax. Benefits phasing in
    // at a large multiplier add $1.50 a dollar up to $3,000, and 10 cents past it: a sale from
    // $3,555.56 pays its tax again. The passes from $100 stay below $2,000; the least cent is
    // 1,999.91, whose tax, 1,999.9145, rounds to itself.
    const exactAt = (sold: number) =>
      sold <= 2000
        ? 100 + 0.95 * sold
        : sold <= 3000
          ? 2000 + 1.5 * (sold - 2000)
          : 3500 + 0.1 * (sold - 3000);
    expect(expectSettled(100, exactAt)).toBeCloseTo(1999.9145, 4);
  });

  it("past the passes, the search settles between the last pass's sale and a paying bound", () => {
    // At 99.9% a sold dollar, 2,000 passes from $10 reach only $8,647.99. The search settles on
    // 9,995.00, whose tax, 9,995.005, rounds to itself.
    expect(expectSettled(10, (sold) => 10 + 0.999 * sold)).toBeCloseTo(
      9995.005,
      4,
    );
  });

  it("throws when the tax rises faster than the sale for good", () => {
    expect(() => settledSaleTax(100, (sold) => 100 + 1.01 * sold)).toThrow(
      /never pays its own tax/,
    );
  });

  it("throws on a tax that isn't a number", () => {
    expect(() => settledSaleTax(100, () => Number.NaN)).toThrow(/no number/);
  });
});

describe("yearSaleSettler", () => {
  /** A year whose conversion `c` has 25% ordinary tax, and whose sold dollar adds `slope` of tax.
   *  `settle` prices each conversion; the search finds the largest one $20,000 covers. */
  function searchYear(
    slope: number,
    settle: (
      c: number,
      start: number,
      exactAt: (s: number) => number,
    ) => number,
  ) {
    let calls = 0;
    const taxes = new Map<number, number>();
    const taxOf = (c: number) => {
      const start = 0.25 * c;
      const tax = settle(c, start, (sold) => {
        calls++;
        return start + slope * sold;
      });
      taxes.set(c, tax);
      return tax;
    };
    const conversion = largestUnder(100_000, taxOf, 20_000);
    return { conversion, taxes, calls };
  }
  const unseeded = (
    _c: number,
    start: number,
    exactAt: (s: number) => number,
  ) => settledSaleTax(start, exactAt);

  for (const slope of [0.5, 0.96, 0.995, 0.999]) {
    it(`at ${slope} a sold dollar, settles every conversion's sale where passes from the ordinary tax do`, () => {
      const before = searchYear(slope, unseeded);
      const after = searchYear(slope, yearSaleSettler());
      expect(after.conversion).toBe(before.conversion);
      expect(after.taxes).toEqual(before.taxes);
      expect(after.calls).toBeLessThanOrEqual(before.calls);
    });
  }

  it("above 99% a sold dollar, a year's conversion search costs about half the calls", () => {
    // The search's first two conversions start from the ordinary tax; each later one starts
    // from a smaller conversion's sale. Passes from the ordinary tax cost 7,885 calls.
    const before = searchYear(0.995, unseeded);
    const after = searchYear(0.995, yearSaleSettler());
    expect(before.calls).toBe(7_885);
    expect(after.calls).toBe(4_082);
  });

  it("where the search settles above the least paying sale, the next conversion starts as before", () => {
    // 99.9 cents a sold dollar to $1,000.05, $1.50 to $3,000, then 10 cents. The least paying sale
    // is about $1,000; the search past the passes settles on about $4,111, which pays too. That
    // sale is not proven least, so it seeds no larger conversion.
    const exactAt = (c: number) => (sold: number) => {
      const atKink = 1 + c + 0.999 * 1000.05;
      if (sold <= 1000.05) return 1 + c + 0.999 * sold;
      if (sold <= 3000) return atKink + 1.5 * (sold - 1000.05);
      return atKink + 1.5 * 1999.95 + 0.1 * (sold - 3000);
    };
    const settle = yearSaleSettler();
    for (const c of [0, 0.02, 0.5, 1]) {
      const before = settledSaleTax(1 + c, exactAt(c));
      expect(before).toBeGreaterThan(4_000);
      expect(settle(c, 1 + c, exactAt(c))).toBe(before);
    }
  });

  it("prices a conversion it settled before in one call", () => {
    const settle = yearSaleSettler();
    const start = 0.25 * 400;
    let calls = 0;
    const exactAt = (sold: number) => {
      calls++;
      return start + 0.995 * sold;
    };
    const first = settle(400, start, exactAt);
    calls = 0;
    expect(settle(400, start, exactAt)).toBe(first);
    expect(calls).toBe(1);
  });

  it("starts a conversion from a smaller conversion's sale, never a larger one's", () => {
    const settle = yearSaleSettler();
    const exactAt = (c: number) => (sold: number) => 0.25 * c + 0.995 * sold;
    const large = settle(1_000, 250, exactAt(1_000));
    const small = settle(500, 125, exactAt(500));
    expect(small).toBe(settledSaleTax(125, exactAt(500)));
    expect(large).toBe(settledSaleTax(250, exactAt(1_000)));
  });
});
