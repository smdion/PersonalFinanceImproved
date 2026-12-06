import { describe, expect, it } from "vitest";
import { settledSaleTax } from "@/lib/pure/engine/projection-year-handlers/conversion-year-reprice";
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
