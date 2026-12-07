/**
 * Widths written by hand in the foundation layer, which can't import the
 * schema (lib/pure reads them): each agrees with its PostgreSQL column, as
 * fitsNumericColumn reads the column.
 */
import { describe, expect, it } from "vitest";
import * as pg from "@/lib/db/schema-pg";
import { fitsNumericColumn } from "@/lib/db/pg-decimal";
import {
  RATE_8_6,
  capToStore,
  percentFromRate,
  rateFromPercent,
} from "@/lib/utils/match-rate";
import { zMoneyNumber } from "@/lib/utils/zod-fields";
import { pct } from "@/lib/pure/investments/annual-rollups";

const { employerMatchRate, employerMatchValue } = pg.contributionAccounts;

describe("hand-written widths agree with their columns", () => {
  it("rateFromPercent: employer_match_rate's width", () => {
    const largest = rateFromPercent("99999999.9999");
    expect(largest).toBe("999999.999999");
    expect(fitsNumericColumn(employerMatchRate, Number(largest))).toBe(true);
    expect(rateFromPercent("100000000")).toBeNull();
    expect(fitsNumericColumn(employerMatchRate, 1_000_000)).toBe(false);
  });

  it("capToStore: employer_max_match_pct's width", () => {
    const column = pg.contributionAccounts.employerMaxMatchPct;
    const largest = capToStore("9999.9999");
    expect(largest).toBe("99.999999");
    expect(fitsNumericColumn(column, Number(largest))).toBe(true);
    expect(capToStore("10000")).toBe("10000");
    expect(fitsNumericColumn(column, 100)).toBe(false);
  });

  it("RATE_8_6: each decimal(8,6) rate column's width", () => {
    for (const column of [
      pg.contributionAccounts.employerMaxMatchPct,
      pg.debts.interestRate,
      pg.returnRateTable.rateOfReturn,
      pg.annualPerformance.annualReturnPct,
      pg.netWorthAnnual.effectiveTaxRate,
    ]) {
      const largest = rateFromPercent("9999.9999", RATE_8_6);
      expect(largest).toBe("99.999999");
      expect(fitsNumericColumn(column, Number(largest))).toBe(true);
      expect(rateFromPercent("10000", RATE_8_6)).toBeNull();
      expect(fitsNumericColumn(column, 100)).toBe(false);
    }
  });

  it("percentFromRate: employer_match_value's width", () => {
    const largest = percentFromRate("9999999999.9999");
    expect(largest).toBe("999999999999.99");
    expect(fitsNumericColumn(employerMatchValue, Number(largest))).toBe(true);
    expect(percentFromRate("10000000000")).toBeNull();
    expect(fitsNumericColumn(employerMatchValue, 1e12)).toBe(false);
  });

  it("pct: annual_return_pct's width", () => {
    const column = pg.annualPerformance.annualReturnPct;
    expect(fitsNumericColumn(column, Number(pct(99.9999994)))).toBe(true);
    expect(pct(99.9999996)).toBeNull();
    expect(fitsNumericColumn(column, 99.9999996)).toBe(false);
  });

  it("zMoneyNumber: a money column's width, decimal(14,2)", () => {
    const money = pg.debts.balance;
    expect(zMoneyNumber.safeParse(999_999_999_999.99).success).toBe(true);
    expect(fitsNumericColumn(money, 999_999_999_999.99)).toBe(true);
    expect(zMoneyNumber.safeParse(1e12).success).toBe(false);
    expect(fitsNumericColumn(money, 1e12)).toBe(false);
  });
});
