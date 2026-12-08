/** Roth basis at the transition after a gap year's draw. Invented figures. */
import { describe, it, expect } from "vitest";
import { computeTaxBucketProjection } from "@/lib/pure/accounts/tax-buckets/tax-bucket-projection";
import type { AccountAnalysisEntry } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import type { EngineYearProjection } from "@/lib/pure/engine/types/index";
import { accountIdKeyOf, entryKeyOf } from "@/lib/pure/accounts/account-part";

const now: AccountAnalysisEntry = {
  performanceAccountId: 4,
  portfolioAccountIds: [1],
  ownerPersonId: 1,
  ownerName: "Alex",
  category: "ira",
  taxType: "taxFree",
  displayName: "Roth IRA",
  balance: 50000,
  slices: [],
  ruleOf55: null,
  rothBasisMeta: {
    year: 2026,
    contributionBasis: 20000,
    conversionBasis: 10000,
    latestConversionYear: 2025,
    conversionLayers: [{ year: 2025, amount: 10000 }],
  } as never,
  costBasis: null,
  ageThresholdStatus: null,
};

const row = (extra: object) =>
  [2026, 2027].map(
    (year, i) =>
      ({
        phase: "accumulation",
        year,
        individualAccountBalances: [
          {
            accountKey: accountIdKeyOf({
              performanceAccountId: 4,
              category: "ira",
              taxType: "taxFree",
              ownerPersonId: 1,
            }),
            name: "Roth IRA",
            category: "ira",
            taxType: "taxFree",
            ownerPersonId: 1,
            balance: 40000,
            contribution: 0,
            ...(i === 1 ? extra : {}),
          },
        ],
      }) as EngineYearProjection,
  );

const meta = (extra: object) =>
  computeTaxBucketProjection({
    nowEntries: [now],
    projectionByYear: row(extra),
    people: [{ id: 1, name: "Alex", birthYear: 1980 }],
  }).entries[0]!.rothBasisMeta!;

describe("Roth basis at the transition", () => {
  it("reads the engine's two figures, whatever the draw order was", () => {
    expect(
      meta({
        roth: {
          contributionBasisRemaining: 6000,
          conversionBasisRemaining: 7000,
        },
      }),
    ).toMatchObject({ contributionBasis: 6000, conversionBasis: 7000 });
  });
  it("zero left is zero, not the starting basis", () => {
    expect(
      meta({
        roth: { contributionBasisRemaining: 0, conversionBasisRemaining: 0 },
      }),
    ).toMatchObject({ contributionBasis: 0, conversionBasis: 0 });
  });
  it("an owner not among the people: no basis, and no stale-basis warning", () => {
    const gone = {
      ...now,
      ownerPersonId: 99,
      rothBasisMeta: { ...now.rothBasisMeta!, year: 2024 },
    };
    const rows = row({}).map((y) => ({
      ...y,
      individualAccountBalances: y.individualAccountBalances.map((b) => ({
        ...b,
        accountKey: entryKeyOf(gone),
        ownerPersonId: 99,
      })),
    })) as EngineYearProjection[];
    const result = computeTaxBucketProjection({
      nowEntries: [gone],
      projectionByYear: rows,
      people: [{ id: 1, name: "Alex", birthYear: 1980 }],
    });
    expect(result.unmatchedAccountNames).toEqual([]);
    expect(result.staleBasisAccountNames).toEqual([]);
    expect(result.entries[0]).toMatchObject({
      balance: 40000,
      rothBasisMeta: null,
      slices: [],
    });
  });
  it("a row with no tracked basis falls back to the entry", () => {
    expect(meta({})).toMatchObject({
      contributionBasis: 20000,
      conversionBasis: 10000,
    });
  });
});
