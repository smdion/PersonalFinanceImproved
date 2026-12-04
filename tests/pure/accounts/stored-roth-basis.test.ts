/**
 * `readStoredRothBasis`: a stored Roth basis figure below zero (saves refuse
 * one, an older install may hold one) is read as 0 and named, never used as
 * stored.
 */
import { describe, it, expect } from "vitest";
import { readStoredRothBasis } from "@/lib/pure/accounts/stored-roth-basis";

const row = (contributionBasis: number, conversionBasis: number) => ({
  year: 2026,
  contributionBasis,
  conversionBasis,
  latestConversionYear: 2024,
});

describe("readStoredRothBasis", () => {
  it("returns a row with no figure below zero as it is", () => {
    const stored = row(5000, 0);
    expect(readStoredRothBasis(stored)).toBe(stored);
  });

  it("reads a negative contribution basis as 0 and names the stored figure", () => {
    expect(readStoredRothBasis(row(-500, 3000))).toEqual({
      ...row(0, 3000),
      belowZero: { contributionBasis: -500 },
    });
  });

  it("reads a negative conversion basis as 0 and names the stored figure", () => {
    expect(readStoredRothBasis(row(5000, -0.01))).toEqual({
      ...row(5000, 0),
      belowZero: { conversionBasis: -0.01 },
    });
  });

  it("names both when both are below zero", () => {
    expect(readStoredRothBasis(row(-1, -2)).belowZero).toEqual({
      contributionBasis: -1,
      conversionBasis: -2,
    });
  });
});
