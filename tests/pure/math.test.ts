/**
 * Edge case tests for math utilities.
 * roundToCents is used in 59+ files — its correctness is load-bearing.
 */
import { describe, it, expect } from "vitest";
import {
  centsOf,
  roundToCents,
  safeDivide,
  sumBy,
  parsePositiveInt,
  toDecimalColumn,
} from "@/lib/utils/math";

describe("parsePositiveInt", () => {
  it("parses a valid positive integer string", () => {
    expect(parsePositiveInt("3")).toBe(3);
    expect(parsePositiveInt("12")).toBe(12);
  });

  it("rejects zero", () => {
    expect(parsePositiveInt("0")).toBeNull();
  });

  it("rejects negative numbers (the `parseInt(x) || null` bug this replaces let these through)", () => {
    expect(parsePositiveInt("-5")).toBeNull();
  });

  it("rejects non-numeric input", () => {
    expect(parsePositiveInt("abc")).toBeNull();
  });

  it("rejects empty string", () => {
    expect(parsePositiveInt("")).toBeNull();
  });

  it("rejects a decimal instead of silently truncating it", () => {
    expect(parsePositiveInt("3.7")).toBeNull();
  });

  it("rejects trailing non-digit garbage (bare parseInt would stop at the first non-digit and return the leading number)", () => {
    expect(parsePositiveInt("3months")).toBeNull();
    expect(parsePositiveInt("3 months")).toBeNull();
    expect(parsePositiveInt("3abc")).toBeNull();
  });

  it("trims surrounding whitespace before validating", () => {
    expect(parsePositiveInt("  3  ")).toBe(3);
  });
});

describe("centsOf", () => {
  it("rounds a number or a decimal string to the cent, in the type sent", () => {
    expect(centsOf(100.006)).toBe(100.01);
    expect(centsOf("45.678")).toBe("45.68");
    expect(centsOf(-12.345)).toBe(-12.35);
  });

  it("keeps an amount already to the cent, or not a number, as sent", () => {
    expect(centsOf("100.00")).toBe("100.00");
    expect(centsOf(12.5)).toBe(12.5);
    expect(centsOf("abc")).toBe("abc");
    expect(centsOf("Infinity")).toBe("Infinity");
    expect(centsOf(Number.NaN)).toBeNaN();
  });
});

describe("roundToCents", () => {
  it("rounds .5-cent boundaries half-away-from-zero", () => {
    expect(roundToCents(1.005)).toBe(1.01);
    expect(roundToCents(1.045)).toBe(1.05);
    expect(roundToCents(2879.105)).toBe(2879.11);
    expect(roundToCents(-1.005)).toBe(-1.01);
    expect(roundToCents(-2879.105)).toBe(-2879.11);
  });

  it("rounds just either side of a .5-cent boundary normally", () => {
    expect(roundToCents(1.004)).toBe(1.0);
    expect(roundToCents(1.006)).toBe(1.01);
    expect(roundToCents(2879.104)).toBe(2879.1);
    expect(roundToCents(-1.004)).toBe(-1.0);
  });

  it("rounds to 2 decimal places", () => {
    expect(roundToCents(1.234)).toBe(1.23);
    expect(roundToCents(1.235)).toBe(1.24); // half-up
    expect(roundToCents(1.999)).toBe(2.0);
  });

  it("handles exact cents (no-op)", () => {
    expect(roundToCents(1.0)).toBe(1.0);
    expect(roundToCents(0.01)).toBe(0.01);
    expect(roundToCents(100.99)).toBe(100.99);
  });

  it("handles zero", () => {
    expect(roundToCents(0)).toBe(0);
    // -0 stays -0 in IEEE 754; Object.is distinguishes, but toBe uses ===
    expect(roundToCents(-0)).toBe(-0);
  });

  it("handles negative values", () => {
    // roundToCents rounds half AWAY from zero, symmetrically with the positive
    // side (see the 0.005 -> 0.01 case below). It is sign * round(abs(x)), so
    // magnitude is rounded identically regardless of sign.
    expect(roundToCents(-1.234)).toBe(-1.23);
    expect(roundToCents(-1.235)).toBe(-1.24); // mirrors 1.235 -> 1.24
    expect(roundToCents(-0.005)).toBe(-0.01); // mirrors 0.005 -> 0.01
  });

  it("handles very small values near zero", () => {
    expect(roundToCents(0.001)).toBe(0);
    expect(roundToCents(0.004)).toBe(0);
    expect(roundToCents(0.005)).toBe(0.01);
    expect(roundToCents(0.009)).toBe(0.01);
  });

  it("handles large values", () => {
    expect(roundToCents(999999999.99)).toBe(999999999.99);
    expect(roundToCents(1234567.891)).toBe(1234567.89);
  });

  it("handles the classic 0.1 + 0.2 float issue", () => {
    // 0.1 + 0.2 = 0.30000000000000004 in IEEE 754
    expect(roundToCents(0.1 + 0.2)).toBe(0.3);
  });
});

describe("safeDivide", () => {
  it("divides normally when denominator is non-zero", () => {
    expect(safeDivide(10, 2)).toBe(5);
    expect(safeDivide(1, 3)).toBeCloseTo(0.333, 2);
  });

  it("returns 0 by default when dividing by zero", () => {
    expect(safeDivide(10, 0)).toBe(0);
  });

  it("returns custom fallback when dividing by zero", () => {
    expect(safeDivide(10, 0, 42)).toBe(42);
  });

  it("returns null when fallback is null", () => {
    expect(safeDivide(10, 0, null)).toBeNull();
  });
});

describe("sumBy", () => {
  it("sums numeric property", () => {
    const items = [{ v: 1 }, { v: 2 }, { v: 3 }];
    expect(sumBy(items, (i) => i.v)).toBe(6);
  });

  it("returns 0 for empty array", () => {
    expect(sumBy([], () => 1)).toBe(0);
  });
});

describe("shareScaleMax / shareScaleTicks", () => {
  it("rounds the largest share up to the next step, between one step and 100%", async () => {
    const { shareScaleMax } = await import("@/lib/utils/math");
    expect(shareScaleMax([0.13, 0.35, 0.17])).toBeCloseTo(0.4);
    expect(shareScaleMax([0.3])).toBeCloseTo(0.3);
    expect(shareScaleMax([0.02])).toBeCloseTo(0.1);
    expect(shareScaleMax([])).toBeCloseTo(0.1);
    expect(shareScaleMax([1.4])).toBe(1);
    expect(shareScaleMax([Number.NaN, 0.21])).toBeCloseTo(0.3);
  });

  it("about five ticks from 0 to the top", async () => {
    const { shareScaleTicks } = await import("@/lib/utils/math");
    expect(shareScaleTicks(0.4)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(shareScaleTicks(0.7)).toEqual([0, 0.2, 0.4, 0.6]);
    expect(shareScaleTicks(1)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });
});

describe("toDecimalColumn", () => {
  it.each([NaN, Infinity, -Infinity])(
    "refuses %s, naming what was being written",
    (value) => {
      expect(() => toDecimalColumn(value, "a test balance")).toThrow(
        `Refused to store a test balance: ${value} isn't a number`,
      );
    },
  );

  it("passes a finite figure as given, or to fixed digits", () => {
    expect(toDecimalColumn(1234.5, "x")).toBe("1234.5");
    expect(toDecimalColumn(-0.1, "x")).toBe("-0.1");
    expect(toDecimalColumn(1234.5, "x", 2)).toBe("1234.50");
    expect(toDecimalColumn(10.123456789, "x", 8)).toBe("10.12345679");
  });
});
