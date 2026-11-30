/** A year's Portfolio row: every account-type category of the year added up,
 *  its lifetime each part's latest lifetime. */
import { describe, expect, it } from "vitest";
import {
  latestByCategory,
  portfolioRow,
} from "@/lib/pure/investments/year-row-values";
import { sumAccounts } from "@/lib/pure/investments/returns";

const flows = (end: number, gain = 0) => ({
  ...sumAccounts([]),
  endBal: end,
  gainLoss: gain,
});
/** A year computed from accounts: its flows and its lifetime gains. */
const computed = (end: number, gain: number, lifetimeGains: number) => ({
  sums: flows(end, gain),
  lifetime: { lifetimeGains, lifetimeContributions: 0, lifetimeMatch: 0 },
});
const stored = (
  category: string,
  year: number,
  end: number,
  gain: number,
  lifetimeGains: number,
) => ({
  category,
  year,
  beginningBalance: "0",
  totalContributions: "0",
  yearlyGainLoss: String(gain),
  endingBalance: String(end),
  employerContributions: "0",
  distributions: "0",
  fees: "0",
  rollovers: "0",
  lifetimeGains: String(lifetimeGains),
  lifetimeContributions: "0",
  lifetimeMatch: "0",
});
const gains = (row: ReturnType<typeof portfolioRow>) =>
  row.lifetime.lifetimeGains;

describe("portfolioRow", () => {
  it("adds a category row with no account rows, and never a rollup row", () => {
    const { sums } = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 5_000, 5_000)]]),
      [
        stored("401k/IRA", 2025, 1, 0, 0),
        stored("HSA", 2025, 20_000, 1_000, 1_000),
        stored("Retirement", 2025, 120_000, 0, 0),
        stored("Portfolio", 2025, 999, 0, 0),
      ],
      [],
    );
    expect(sums.endBal).toBe(120_000);
    expect(sums.gainLoss).toBe(6_000);
  });

  it("with no earlier Portfolio row (a demo-shaped seed), adds the categories' lifetimes", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 5_000, 25_000)]]),
      [],
      [stored("401k/IRA", 2024, 95_000, 4_000, 20_000)],
    );
    expect(gains(row)).toBe(25_000);
  });

  it("keeps a closed category's last lifetime", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 5_000, 5_000)]]),
      [],
      [
        stored("Brokerage", 2022, 0, 0, 3_000),
        stored("Portfolio", 2022, 0, 0, 3_000),
      ],
    );
    expect(gains(row)).toBe(8_000);
  });

  it("ignores a doubled earlier Portfolio lifetime: the categories' lifetimes rule", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 5_000, 25_000)]]),
      [],
      [
        stored("401k/IRA", 2024, 95_000, 4_000, 20_000),
        stored("Portfolio", 2024, 190_000, 8_000, 40_000),
      ],
    );
    expect(gains(row)).toBe(25_000);
  });

  it("adds history kept only in Portfolio rows when the categories open at 0", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 5_000, 9_000)]]),
      [],
      [
        stored("Portfolio", 2020, 50_000, 2_000, 7_000),
        stored("401k/IRA", 2021, 95_000, 4_000, 4_000),
      ],
    );
    expect(gains(row)).toBe(16_000);
  });

  it("adds nothing more when the categories open at the cumulative total", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 5_000, 16_000)]]),
      [],
      [
        stored("Portfolio", 2020, 50_000, 2_000, 7_000),
        stored("401k/IRA", 2021, 95_000, 4_000, 11_000),
      ],
    );
    expect(gains(row)).toBe(16_000);
  });

  it("adds Portfolio-only history before categories that start this year from 0", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 5_000, 5_000)]]),
      [],
      [stored("Portfolio", 2024, 50_000, 2_000, 7_000)],
    );
    expect(gains(row)).toBe(12_000);
  });

  it("subtracts what a later-starting category carried in, so its old part counts once", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 500, 3_000)]]),
      [],
      [
        stored("Portfolio", 2019, 50_000, 0, 10_000),
        stored("401k/IRA", 2020, 1_000, 1_000, 1_000),
        stored("Brokerage", 2022, 9_000, 500, 4_500),
      ],
    );
    // 3,000 + Brokerage's 4,500 + (10,000 − its carried-in 4,000).
    expect(gains(row)).toBe(13_500);
  });

  it("subtracts only the carried part when first-year openings are mixed", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 500, 4_000)]]),
      [],
      [
        stored("Portfolio", 2019, 50_000, 0, 10_000),
        stored("401k/IRA", 2020, 1_000, 500, 3_500),
        stored("HSA", 2020, 1_000, 200, 200),
      ],
    );
    // 4,000 + HSA's 200 + (10,000 − 401k/IRA's carried-in 3,000).
    expect(gains(row)).toBe(11_200);
  });

  it("subtracts what a reviewed row for a category new this year carried in", () => {
    const row = portfolioRow(
      new Map([["HSA", computed(20_000, 500, 2_500)]]),
      [],
      [stored("Portfolio", 2024, 50_000, 0, 7_000)],
    );
    expect(gains(row)).toBe(7_500);
  });

  it("keeps negative Portfolio-only lifetime gains when the categories open at 0", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 500, 500)]]),
      [],
      [stored("Portfolio", 2024, 50_000, 0, -2_000)],
    );
    expect(gains(row)).toBe(-1_500);
  });

  it("lets the gains left after a category's carry-in go below 0", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(100_000, 100, 1_400)]]),
      [],
      [
        stored("Portfolio", 2019, 50_000, 0, 500),
        stored("401k/IRA", 2020, 1_000, 100, 1_300),
      ],
    );
    // 1,400 + (500 − 401k/IRA's carried-in 1,200).
    expect(gains(row)).toBe(700);
  });

  it("keeps cents", () => {
    const row = portfolioRow(
      new Map([["401k/IRA", computed(1_000, 100.08, 500.33)]]),
      [],
      [
        stored("Portfolio", 2020, 1_000, 0, 1_000.1),
        stored("401k/IRA", 2021, 1_000, 0.2, 400.25),
      ],
    );
    // 500.33 + (1,000.10 − 400.05).
    expect(gains(row).toFixed(2)).toBe("1100.38");
  });
});

describe("latestByCategory", () => {
  it("takes each category's latest earlier row, across a gap year", () => {
    const latest = latestByCategory([
      stored("401k/IRA", 2021, 0, 0, 1),
      stored("401k/IRA", 2022, 0, 0, 2),
      stored("HSA", 2020, 0, 0, 3),
    ]);
    expect(latest.get("401k/IRA")?.year).toBe(2022);
    expect(latest.get("HSA")?.year).toBe(2020);
  });
});
