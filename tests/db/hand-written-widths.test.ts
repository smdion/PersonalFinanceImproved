/**
 * Widths written by hand in the foundation layer, which can't import the
 * schema (lib/pure reads them): each agrees with its PostgreSQL column, as
 * fitsNumericColumn reads the column.
 */
import { describe, expect, it } from "vitest";
import * as pg from "@/lib/db/schema-pg";
import { fitsNumericColumn } from "@/lib/db/pg-decimal";
import { percentFromRate, rateFromPercent } from "@/lib/utils/match-rate";
import { zMoneyNumber } from "@/lib/utils/zod-fields";

const { employerMatchRate, employerMatchValue } = pg.contributionAccounts;

describe("hand-written widths agree with their columns", () => {
  it("rateFromPercent: employer_match_rate's width", () => {
    const largest = rateFromPercent("99999999.9999");
    expect(largest).toBe("999999.999999");
    expect(fitsNumericColumn(employerMatchRate, Number(largest))).toBe(true);
    expect(rateFromPercent("100000000")).toBeNull();
    expect(fitsNumericColumn(employerMatchRate, 1_000_000)).toBe(false);
  });

  it("percentFromRate: employer_match_value's width", () => {
    const largest = percentFromRate("9999999999.9999");
    expect(largest).toBe("999999999999.99");
    expect(fitsNumericColumn(employerMatchValue, Number(largest))).toBe(true);
    expect(percentFromRate("10000000000")).toBeNull();
    expect(fitsNumericColumn(employerMatchValue, 1e12)).toBe(false);
  });

  it("zMoneyNumber: a money column's width, decimal(14,2)", () => {
    const money = pg.debts.balance;
    expect(zMoneyNumber.safeParse(999_999_999_999.99).success).toBe(true);
    expect(fitsNumericColumn(money, 999_999_999_999.99)).toBe(true);
    expect(zMoneyNumber.safeParse(1e12).success).toBe(false);
    expect(fitsNumericColumn(money, 1e12)).toBe(false);
  });
});
