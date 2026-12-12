/**
 * annual-rollups.ts: a category's sums as annual_performance columns and
 * back. A return too large for annual_return_pct is stored as null, and a
 * null stored return is computed from the row's flows where it's read.
 */
import { describe, expect, it } from "vitest";
import {
  pct,
  rollupColumns,
  storedOrComputedReturn,
  storedReturnAfterEdit,
} from "@/lib/pure/investments/annual-rollups";
import { sumAccounts } from "@/lib/pure/investments/returns";

describe("pct", () => {
  it("writes a return at the column's six places", () => {
    expect(pct(0.0712345678)).toBe("0.071235");
    expect(pct(-0.5)).toBe("-0.500000");
    expect(pct(null)).toBeNull();
  });

  it("stores no return past ±10,000%, rounding included", () => {
    expect(pct(99.9999994)).toBe("99.999999");
    expect(pct(99.9999996)).toBeNull();
    expect(pct(-100)).toBeNull();
    expect(pct(1e25)).toBeNull();
  });
});

describe("storedOrComputedReturn", () => {
  const row = {
    beginningBalance: "1",
    totalContributions: "0",
    yearlyGainLoss: "500",
    distributions: "0",
    fees: "0",
    rollovers: "0",
  };

  it("trusts a stored return, and computes one that isn't stored", () => {
    expect(storedOrComputedReturn({ ...row, annualReturnPct: "0.05" })).toBe(
      0.05,
    );
    expect(storedOrComputedReturn({ ...row, annualReturnPct: null })).toBe(500);
    expect(
      storedOrComputedReturn({
        ...row,
        beginningBalance: 0,
        annualReturnPct: null,
      }),
    ).toBeNull();
  });
});

describe("rollupColumns", () => {
  it("a year opened with $1 that gained $500 stores its flows and no return", () => {
    const sums = {
      ...sumAccounts([]),
      beginBal: 1,
      gainLoss: 500,
      endBal: 501,
    };
    const columns = rollupColumns(sums);
    expect(columns.yearlyGainLoss).toBe("500.00");
    expect(columns.endingBalance).toBe("501.00");
    expect(columns.annualReturnPct).toBeNull();
  });
});

describe("storedReturnAfterEdit", () => {
  const row = { annualReturnPct: "0.3" };
  const moved = (change: Partial<ReturnType<typeof sumAccounts>>) => ({
    ...sumAccounts([]),
    ...change,
  });

  it("an open row's return is read from its flows", () => {
    expect(storedReturnAfterEdit(row, moved({ gainLoss: 60 }))).toBeNull();
    expect(storedReturnAfterEdit(row, moved({ contribs: 100 }))).toBeNull();
  });

  it("an edit the return doesn't read keeps it", () => {
    expect(storedReturnAfterEdit(row, moved({ endBal: 10, employer: 5 }))).toBe(
      "0.3",
    );
  });
});
