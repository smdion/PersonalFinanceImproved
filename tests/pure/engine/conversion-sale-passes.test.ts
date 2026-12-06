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
    // A $9,600 gap at 96% a pass is far more than the passes close: the search settles it, on
    // 9,999.88 (the least cent whose tax, 9,999.8848, rounds to no more than itself).
    expect(expectSettled(400, (sold) => 400 + 0.96 * sold)).toBeCloseTo(
      9999.8848,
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
