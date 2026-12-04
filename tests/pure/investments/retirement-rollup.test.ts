/** The Performance Retirement rollup counts each account by its own stored
 *  parent category, leaves out a year it can't split, and has no lifetime. */
import { describe, expect, it } from "vitest";
import { withRetirementRollup } from "@/lib/pure/investments/retirement-rollup";
import { performanceAnnualRows } from "@/lib/pure/investments/performance-annual-rows";

type Annual = Parameters<typeof performanceAnnualRows>[0][number];
type Account = Parameters<typeof performanceAnnualRows>[1][number];

const masters = [
  { id: 1, accountType: "401k", parentCategory: "Retirement" },
  { id: 2, accountType: "401k", parentCategory: "Portfolio" },
  { id: 3, accountType: "brokerage", parentCategory: "Retirement" },
  { id: 4, accountType: "brokerage", parentCategory: "Portfolio" },
].map((m) => ({ ...m, institution: "Acme", accountLabel: `Acct ${m.id}` }));
const allLookups = new Map(masters.map((m) => [m.id, m]));
const lookupsOf = (ids: number[]) =>
  new Map(ids.map((id) => [id, allLookups.get(id)!]));

const account = (id: number, year: number, end: number): Account => ({
  id: id * 100 + year,
  year,
  institution: "Acme",
  accountLabel: `Acct ${id}`,
  performanceAccountId: id,
  parentCategory: allLookups.get(id)!.parentCategory,
  beginningBalance: "0",
  totalContributions: String(end),
  yearlyGainLoss: "0",
  endingBalance: String(end),
  employerContributions: "0",
  distributions: "0",
  fees: "0",
  rollovers: "0",
});

const finalized = (category: string, year: number, end: number): Annual => ({
  id: year,
  year,
  category,
  beginningBalance: "0",
  totalContributions: String(end),
  yearlyGainLoss: "0",
  endingBalance: String(end),
  annualReturnPct: null,
  employerContributions: "0",
  distributions: "0",
  fees: "0",
  rollovers: "0",
  lifetimeGains: "0",
  lifetimeContributions: String(end),
  lifetimeMatch: "0",
  isCurrentYear: false,
  isFinalized: true,
});

function rollup(
  annual: Annual[],
  accounts: Account[],
  lookups = lookupsOf([1, 2, 3]),
) {
  const { currentYear, annualRows: categoryRows } = performanceAnnualRows(
    annual,
    accounts,
    lookups,
  );
  const result = withRetirementRollup(
    categoryRows,
    accounts,
    lookups,
    currentYear,
  );
  const retirement = (year: number) =>
    result.annualRows.find(
      (r) => r.year === year && r.category === "Retirement",
    );
  return { ...result, categoryRows, retirement };
}

describe("withRetirementRollup", () => {
  it("a Portfolio-parented 401k leaves Retirement; a Retirement brokerage joins it", () => {
    const { retirement, unsplitYears } = rollup(
      [finalized("401k/IRA", 2025, 1500)],
      [account(1, 2025, 1000), account(2, 2025, 500), account(3, 2025, 200)],
    );
    expect(retirement(2025)?.endingBalance).toBe(1200);
    expect(retirement(2025)?.totalContributions).toBe(1200);
    expect(unsplitYears).toEqual([]);
  });

  it("a Retirement row has no lifetime of its own", () => {
    const { retirement } = rollup(
      [finalized("401k/IRA", 2025, 1500)],
      [account(1, 2025, 1000), account(2, 2025, 500)],
    );
    expect(retirement(2025)).toMatchObject({
      lifetimeGains: null,
      lifetimeContributions: null,
      lifetimeMatch: null,
    });
  });

  it("every category row, Portfolio's lifetime included, comes back as it went in", () => {
    const { annualRows, categoryRows } = rollup(
      [finalized("401k/IRA", 2024, 800), finalized("Portfolio", 2024, 800)],
      [account(1, 2025, 1000), account(2, 2025, 500), account(3, 2025, 200)],
    );
    const rest = annualRows.filter((r) => r.category !== "Retirement");
    expect(rest).toHaveLength(categoryRows.length);
    expect(rest).toEqual(expect.arrayContaining(categoryRows));
  });

  it("a finalized category row with no account rows, where a Portfolio 401k exists, is named, not guessed", () => {
    const { retirement, unsplitYears } = rollup(
      [finalized("401k/IRA", 2023, 900), finalized("401k/IRA", 2025, 1500)],
      [account(1, 2025, 1000), account(2, 2025, 500)],
    );
    expect(retirement(2023)).toBeUndefined();
    expect(unsplitYears).toEqual([2023]);
    expect(retirement(2025)?.endingBalance).toBe(1000);
  });

  it("a finalized mixed row that its account rows don't add up to is named, not guessed", () => {
    const { retirement, unsplitYears } = rollup(
      [finalized("401k/IRA", 2025, 1800)],
      [account(1, 2025, 1000), account(2, 2025, 500)],
    );
    expect(retirement(2025)).toBeUndefined();
    expect(unsplitYears).toEqual([2025]);
  });

  it("a seeded brokerage row split between parents but not covered by its accounts is named", () => {
    const { retirement, unsplitYears } = rollup(
      [finalized("Brokerage", 2025, 900)],
      [account(3, 2025, 200), account(4, 2025, 500)],
      lookupsOf([3, 4]),
    );
    expect(retirement(2025)).toBeUndefined();
    expect(unsplitYears).toEqual([2025]);
  });

  it("with no account of the category on the other side, its row counts whole", () => {
    const { retirement, unsplitYears } = rollup(
      [finalized("401k/IRA", 2023, 900)],
      [],
      lookupsOf([1]),
    );
    expect(retirement(2023)?.endingBalance).toBe(900);
    expect(unsplitYears).toEqual([]);
  });
});
