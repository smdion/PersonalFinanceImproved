/** Tax Buckets "at retirement" for a household whose retirement starts in
 *  year 0: today's opening balances, judged in year 0 under the plan's
 *  assumptions; year 0's row is never read. Invented figures. */
import { describe, it, expect } from "vitest";
import { computeTaxBucketProjection } from "@/lib/pure/accounts/tax-buckets/tax-bucket-projection";
import type { AccountAnalysisEntry } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import type { EngineYearProjection } from "@/lib/pure/engine/types/index";
import { entryKeyOf } from "@/lib/pure/accounts/account-part";
import { penaltyFreePrefixAmount } from "@/lib/pure/accounts/early-access";
import { transitionPointOf } from "@/lib/pure/accounts/tax-buckets/tax-bucket-transition";

const plan401k: AccountAnalysisEntry = {
  performanceAccountId: 4,
  portfolioAccountIds: [1],
  ownerPersonId: 1,
  ownerName: "Alex",
  category: "401k",
  taxType: "preTax",
  displayName: "Alex 401k",
  balance: 300000,
  slices: [],
  // Still working today: the "now" view counts only a real separation.
  ruleOf55: {
    eligible: false,
    separationYear: null,
    source: "active",
    knownFutureSeparationYear: null,
  },
  rothBasisMeta: null,
  costBasis: null,
  ageThresholdStatus: null,
};

const brokerage: AccountAnalysisEntry = {
  ...plan401k,
  performanceAccountId: 5,
  portfolioAccountIds: [2],
  category: "brokerage",
  taxType: "afterTax",
  displayName: "Alex Brokerage",
  balance: 80000,
  ruleOf55: null,
  costBasis: 50000,
};

/** Retirement years only: year 0's row closes 2026 after its draws. */
const retiredYears = [2026, 2027].map(
  (year) =>
    ({
      phase: "decumulation",
      year,
      individualAccountBalances: [plan401k, brokerage].map((now) => ({
        accountKey: entryKeyOf(now),
        name: now.displayName,
        category: now.category,
        taxType: now.taxType,
        ownerPersonId: 1,
        balance: now.balance / 2,
        costBasis: 1,
        contribution: 0,
      })),
    }) as EngineYearProjection,
);

const project = (retirementYear: number) =>
  computeTaxBucketProjection({
    nowEntries: [plan401k, brokerage],
    projectionByYear: retiredYears,
    // 56 in 2026.
    people: [{ id: 1, name: "Alex", birthYear: 1970 }],
    retirementYearByPersonId: new Map([[1, 2026]]),
    retirementYear,
  });

describe("computeTaxBucketProjection — retirement starts this year", () => {
  it("shows today's opening balances, never year 0's row", () => {
    const result = project(2026);
    expect(result.transitionYear).toBe(2026);
    expect(result.retirementStartsThisYear).toBe(true);
    expect(result.unmatchedAccountNames).toEqual([]);
    const [k401, kBrokerage] = result.entries;
    expect(k401!.balance).toBe(300000);
    expect(kBrokerage!.balance).toBe(80000);
    expect(kBrokerage!.costBasis).toBe(50000);
  });

  it("judges Rule of 55 in year 0, the job ending as the plan retires", () => {
    const [k401] = project(2026).entries;
    expect(k401!.ruleOf55).toMatchObject({
      eligible: true,
      separationYear: 2026,
    });
    expect(penaltyFreePrefixAmount(k401!.slices)).toBe(300000);
  });

  it("keeps the empty state when retirement began before this year", () => {
    const result = project(2025);
    expect(result.transitionYear).toBeNull();
    expect(result.retirementStartsThisYear).toBe(false);
    expect(result.entries).toEqual([]);
  });

  it("the transition point keys today's balances by each entry's part", () => {
    const point = transitionPointOf(retiredYears, [plan401k, brokerage], 2026);
    expect(point?.startsThisYear).toBe(true);
    expect(point?.accumulationYears).toEqual([]);
    expect(point?.balanceByKey.get(entryKeyOf(brokerage))).toEqual({
      balance: 80000,
    });
    expect(transitionPointOf([], [plan401k], 2026)).toBeNull();
  });

  it("a household still working reads the last working year's row", () => {
    const working = retiredYears.map(
      (y) => ({ ...y, phase: "accumulation" }) as EngineYearProjection,
    );
    const result = computeTaxBucketProjection({
      nowEntries: [plan401k, brokerage],
      projectionByYear: working,
      people: [{ id: 1, name: "Alex", birthYear: 1970 }],
      retirementYear: 2028,
    });
    expect(result.transitionYear).toBe(2027);
    expect(result.retirementStartsThisYear).toBe(false);
    expect(result.entries[0]!.balance).toBe(150000);
  });
});
