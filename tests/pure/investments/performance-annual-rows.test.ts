/**
 * The Performance summary's annual rows (lib/pure/investments/performance-
 * annual-rows.ts), on the invented household in
 * tests/helpers/performance-household.ts.
 */
import { describe, expect, it } from "vitest";
import { withRetirementRollup } from "@/lib/pure/investments/retirement-rollup";
import {
  performanceAnnualRows,
  performanceCategories,
  performanceLifetimeFlows,
} from "@/lib/pure/investments/performance-annual-rows";
import { household, perfLookups } from "../../helpers/performance-household";

function summarize() {
  const { accounts, annual } = household();
  const { currentYear, annualRows: categoryRows } = performanceAnnualRows(
    annual,
    accounts,
    perfLookups,
  );
  const { annualRows } = withRetirementRollup(
    categoryRows,
    accounts,
    perfLookups,
    currentYear,
  );
  return { accounts, currentYear, annualRows, categoryRows };
}

const row = (
  rows: ReturnType<typeof summarize>["annualRows"],
  year: number,
  category: string,
) => rows.find((r) => r.year === year && r.category === category);

describe("performance summary annual rows", () => {
  it("builds each category's row from the account rows, and Portfolio from the categories", () => {
    const { currentYear, annualRows, accounts } = summarize();
    expect(currentYear).toBeNull();
    expect(row(annualRows, 2025, "401k/IRA")?.endingBalance).toBe(1145);
    expect(row(annualRows, 2025, "Brokerage")?.endingBalance).toBe(715);
    const portfolio = row(annualRows, 2025, "Portfolio");
    expect(portfolio?.endingBalance).toBe(1860);
    expect(portfolio?.lifetimeGains).toBe(80);
    expect(portfolio?.lifetimeContributions).toBe(100);
    expect(portfolio?.lifetimeMatch).toBe(10);
    // The account rows' parentCategory, as stored, is the master's.
    expect(accounts.map((a) => a.parentCategory)).toEqual([
      "Retirement",
      "Portfolio",
      "Retirement",
    ]);
  });

  it("rolls Retirement up from the 401k and the Retirement-goal brokerage account, dropping a stray stored Retirement row", () => {
    const { annualRows } = summarize();
    const retirement = row(annualRows, 2025, "Retirement");
    expect(retirement?.endingBalance).toBe(1355);
    expect(retirement?.yearlyGainLoss).toBe(60);
    expect(retirement?.lifetimeGains).toBeNull();
    expect(retirement?.lifetimeContributions).toBeNull();
    expect(retirement?.lifetimeMatch).toBeNull();
    expect(annualRows.some((r) => r.year === 2024)).toBe(false);
    expect(annualRows.map((r) => r.year)).toEqual(
      [...annualRows.map((r) => r.year)].sort((a, b) => a - b),
    );
  });

  it("shows an open year's Portfolio lifetime as its categories' lifetimes added, never a doubled earlier Portfolio row plus flows", () => {
    const { accounts, annual } = household();
    const finalized2024 = (id: number, category: string, gains: string) => ({
      ...annual[0]!,
      id,
      category,
      lifetimeGains: gains,
    });
    const { annualRows } = performanceAnnualRows(
      [
        finalized2024(10, "401k/IRA", "1000"),
        finalized2024(11, "Portfolio", "2000"),
      ],
      accounts,
      perfLookups,
    );
    // 401k/IRA 1,000 + 50; Brokerage 20 + 10 (2025 is open).
    expect(row(annualRows, 2025, "401k/IRA")?.lifetimeGains).toBe(1050);
    expect(row(annualRows, 2025, "Portfolio")?.lifetimeGains).toBe(1080);
    expect(row(annualRows, 2024, "Portfolio")?.lifetimeGains).toBe(2000);
  });

  it("starts an open first row from the history it carried in, as finalizing reads it", () => {
    const { accounts, annual } = household();
    const { annualRows } = performanceAnnualRows(
      [
        {
          ...annual[0]!,
          id: 10,
          category: "401k/IRA",
          yearlyGainLoss: "100",
          lifetimeGains: "1000",
          isFinalized: false,
        },
      ],
      accounts,
      perfLookups,
    );
    // 2024 as stored (900 carried in + 100); 2025 adds its 50.
    expect(row(annualRows, 2024, "401k/IRA")?.lifetimeGains).toBe(1000);
    expect(row(annualRows, 2025, "401k/IRA")?.lifetimeGains).toBe(1050);
  });

  it("shows Portfolio for a year with category rows but no account rows, by the same rule", () => {
    const { accounts, annual } = household();
    const open2023 = (id: number, category: string, end: string) => ({
      ...annual[0]!,
      id,
      year: 2023,
      category,
      yearlyGainLoss: "100",
      endingBalance: end,
      lifetimeGains: "400",
      isFinalized: false,
    });
    const { annualRows } = performanceAnnualRows(
      [open2023(10, "401k/IRA", "900"), open2023(11, "Brokerage", "500")],
      accounts,
      perfLookups,
    );
    const portfolio = row(annualRows, 2023, "Portfolio");
    expect(portfolio?.endingBalance).toBe(1400);
    // Each category's 400 as stored.
    expect(portfolio?.lifetimeGains).toBe(800);
  });

  it("runs an open Portfolio-only history on from what it carried in, before the first category year", () => {
    const { accounts, annual } = household();
    const { annualRows } = performanceAnnualRows(
      [
        {
          ...annual[0]!,
          id: 10,
          year: 2023,
          category: "Portfolio",
          yearlyGainLoss: "100",
          lifetimeGains: "700",
          isFinalized: false,
        },
      ],
      accounts,
      perfLookups,
    );
    // 2023 as stored (600 carried in + 100); 2025's categories (gains 80,
    // opening at 0) carry the 700 as Portfolio-only history.
    expect(row(annualRows, 2023, "Portfolio")?.lifetimeGains).toBe(700);
    expect(row(annualRows, 2025, "Portfolio")?.lifetimeGains).toBe(780);
  });

  it("lists the account-type categories, then the rollups", () => {
    const { annualRows } = summarize();
    expect(performanceCategories(annualRows)).toEqual({
      accountTypeCategories: ["401k/IRA", "Brokerage"],
      parentCategories: ["Retirement", "Portfolio"],
      categories: ["401k/IRA", "Brokerage", "Retirement", "Portfolio"],
    });
  });

  it("sums lifetime fees and distributions over the Portfolio rows", () => {
    const { categoryRows } = summarize();
    expect(performanceLifetimeFlows(categoryRows)).toEqual({
      lifetimeFees: 5,
      lifetimeDistributions: 15,
    });
  });
});
