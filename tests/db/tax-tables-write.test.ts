/**
 * The tax tables as a save writes them: dollars 0 or more, within a money
 * column and in whole cents; rates from 0 to 1; the LTCG and IRMAA tables
 * then checked as their read schemas check them. Stored rows still read.
 */
import { describe, it, expect } from "vitest";
import {
  fplByHouseholdAmountsSchema,
  ltcgBracketsSchema,
} from "@/lib/db/shapes/json-schemas";
import {
  fplByHouseholdAmountsWriteSchema,
  irmaaBracketsWriteSchema,
  ltcgBracketsWriteSchema,
  taxBracketsWriteSchema,
} from "@/lib/db/shapes/tax-bracket-write";

const fpl = (dollars: number) =>
  Object.fromEntries(
    ["1", "2", "3", "4", "5", "6", "7", "8"].map((size) => [size, dollars]),
  );

describe("tax tables as a save writes them", () => {
  it("rounds a withholding row's dollars to cents and keeps its rate", () => {
    expect(
      taxBracketsWriteSchema.parse([
        { threshold: 1000.004, baseWithholding: 12.345, rate: 0.0765 },
      ]),
    ).toEqual([{ threshold: 1000, baseWithholding: 12.35, rate: 0.0765 }]);
  });

  it.each([
    ["threshold", { threshold: 1e13, baseWithholding: 0, rate: 0.1 }],
    ["baseWithholding", { threshold: 0, baseWithholding: 1e13, rate: 0.1 }],
    ["rate", { threshold: 0, baseWithholding: 0, rate: 1.5 }],
  ])("refuses a withholding row's %s out of range", (field, row) => {
    const result = taxBracketsWriteSchema.safeParse([row]);
    expect(result.error?.issues[0]?.path).toEqual([0, field]);
  });

  it("refuses an LTCG threshold past a money column, and keeps the read checks", () => {
    expect(
      ltcgBracketsWriteSchema.safeParse([
        { threshold: 1e13, rate: 0 },
        { threshold: null, rate: 0.2 },
      ]).success,
    ).toBe(false);
    expect(
      ltcgBracketsWriteSchema.safeParse([{ threshold: 1000, rate: 0 }]).success,
    ).toBe(false);
    expect(
      ltcgBracketsWriteSchema.safeParse([
        { threshold: 48_350, rate: 0 },
        { threshold: null, rate: 0.15 },
      ]).success,
    ).toBe(true);
  });

  it("refuses an IRMAA surcharge past a money column", () => {
    expect(
      irmaaBracketsWriteSchema.safeParse([
        { magiThreshold: 106_000, annualSurcharge: 1e13 },
      ]).success,
    ).toBe(false);
  });

  it("refuses an FPL amount past a money column, and takes every size", () => {
    expect(fplByHouseholdAmountsWriteSchema.safeParse(fpl(1e13)).success).toBe(
      false,
    );
    expect(fplByHouseholdAmountsWriteSchema.parse(fpl(15_650.004))).toEqual(
      fpl(15_650),
    );
  });

  it("a stored row past these ranges still reads", () => {
    expect(fplByHouseholdAmountsSchema.safeParse(fpl(1e13)).success).toBe(true);
    expect(
      ltcgBracketsSchema.safeParse([{ threshold: null, rate: 0.2 }]).success,
    ).toBe(true);
  });
});
