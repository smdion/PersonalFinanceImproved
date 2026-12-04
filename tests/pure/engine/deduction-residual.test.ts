/**
 * deduction-residual.ts: the standard deduction's part a Pub 15-T table
 * leaves out (Worksheet 1A line 1g), which every gross-income reader of the
 * table (rate, income cap, conversion tax, the draw walk) adds back.
 */
import { describe, expect, it } from "vitest";
import { deductionResidual } from "@/lib/pure/engine/deduction-residual";

// A 2026 Single-shaped table: untaxed to 8,600, then 10%.
const TABLE = [
  { threshold: 0, rate: 0 },
  { threshold: 8_600, rate: 0.1 },
  { threshold: 20_000, rate: 0.12 },
];

describe("deductionResidual", () => {
  it("is the deduction less the first taxed row's threshold", () => {
    // 16,100 − 8,600 = 7,500.
    expect(deductionResidual(TABLE, 16_100)).toBe(7_500);
  });

  it("is never below 0", () => {
    expect(deductionResidual(TABLE, 5_000)).toBe(0);
  });

  it("with no taxed row, the whole deduction is left out", () => {
    const untaxed = [{ threshold: 0, rate: 0 }];
    expect(deductionResidual(untaxed, 16_100)).toBe(16_100);
  });
});
