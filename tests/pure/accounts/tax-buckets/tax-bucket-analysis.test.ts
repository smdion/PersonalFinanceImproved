/**
 * Tests for computeTaxBucketAnalysis — the pure combining layer joining
 * the shared tax-bucket extraction, rothBasis rows, and the early-access
 * (Rule of 55 / Roth ordering) helper.
 */
import { describe, it, expect } from "vitest";
import { computeTaxBucketAnalysis } from "@/lib/pure/accounts/tax-buckets/tax-bucket-analysis";
import { computeTaxBucketBreakdown } from "@/lib/pure/accounts/tax-buckets/tax-buckets";
import type { TaxBucketSnapshotAccount } from "@/lib/pure/accounts/tax-buckets/tax-buckets";
import { buildBuckets } from "@/app/(dashboard)/tax-buckets/tax-buckets-grouping";

const people = [
  { id: 1, name: "Alex", birthYear: 1987 },
  { id: 2, name: "Sam", birthYear: 1991 },
];

/** Each row its own `portfolio_accounts.id`, as the loader gives it. */
let nextRowId = 0;
function account(
  overrides: Partial<TaxBucketSnapshotAccount>,
): TaxBucketSnapshotAccount {
  nextRowId += 1;
  return {
    portfolioAccountId: nextRowId,
    institution: "Fidelity",
    taxType: "preTax",
    accountType: "401k",
    subType: null,
    label: null,
    parentCategory: "Retirement",
    amount: 0,
    ownerPersonId: 1,
    performanceAccountId: 1,
    displayName: null,
    accountLabel: "Alex 401k (Fidelity)",
    ...overrides,
  };
}

describe("computeTaxBucketAnalysis", () => {
  it("splits a joint Roth IRA into two independently-computed per-person entries", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({
        institution: "Vanguard",
        accountType: "ira",
        taxType: "taxFree",
        performanceAccountId: 5,
        ownerPersonId: 1,
        amount: 188268.24,
        accountLabel: "IRA (Vanguard)",
      }),
      account({
        institution: "Vanguard",
        accountType: "ira",
        taxType: "taxFree",
        performanceAccountId: 5,
        ownerPersonId: 2,
        amount: 101817.45,
        accountLabel: "IRA (Vanguard)",
      }),
    ];
    const breakdown = computeTaxBucketBreakdown({ accounts }, people, []);

    const result = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 5,
          accountType: "ira",
          ownerPersonId: null, // joint at the performanceAccounts level
          isActive: true,
          separationDate: null,
          accountLabel: "IRA (Vanguard)",
          displayName: null,
          institution: "Vanguard",
        },
      ],
      jobLinks: [],
      rothBasisRows: [
        {
          performanceAccountId: 5,
          ownerPersonId: 1,
          contributionBasis: 40000,
          conversionBasis: 0,
          latestConversionYear: null,
          conversionLayers: [],
          year: 2026,
          isSeeded: false,
          updatedAt: new Date("2026-01-01T00:00:00"),
        },
        {
          performanceAccountId: 5,
          ownerPersonId: 2,
          contributionBasis: 20000,
          conversionBasis: 0,
          latestConversionYear: null,
          conversionLayers: [],
          year: 2026,
          isSeeded: false,
          updatedAt: new Date("2026-01-01T00:00:00"),
        },
      ],
      people,
      currentDate: new Date("2026-01-01T00:00:00"),
    });

    const alex = result.find((r) => r.ownerPersonId === 1)!;
    const sam = result.find((r) => r.ownerPersonId === 2)!;
    expect(alex.balance).toBeCloseTo(188268.24, 2);
    expect(
      alex.slices.find((s) => s.label === "Contribution basis")?.amount,
    ).toBe(40000);
    expect(sam.balance).toBeCloseTo(101817.45, 2);
    expect(
      sam.slices.find((s) => s.label === "Contribution basis")?.amount,
    ).toBe(20000);
  });

  it("computes Brokerage's age-independent cost-basis split for a jointly-owned (null ownerPersonId) account, but never Rule of 55 (no owner/age to resolve)", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({
        institution: "Vanguard",
        accountType: "brokerage",
        taxType: "afterTax",
        performanceAccountId: 6,
        ownerPersonId: null,
        amount: 7708.6,
        accountLabel: "Long Term Brokerage (Vanguard)",
      }),
    ];
    const breakdown = computeTaxBucketBreakdown({ accounts }, people, [
      { id: 6, isActive: true, accountType: "brokerage", costBasis: "4942.56" },
    ]);

    const result = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 6,
          accountType: "brokerage",
          ownerPersonId: null,
          isActive: true,
          separationDate: null,
          accountLabel: "Long Term Brokerage (Vanguard)",
          displayName: null,
          institution: "Vanguard",
        },
      ],
      jobLinks: [],
      rothBasisRows: [],
      people,
      currentDate: new Date("2026-01-01T00:00:00"),
    });

    expect(result).toHaveLength(1);
    expect(result[0]!.ownerPersonId).toBeNull();
    expect(result[0]!.costBasis).toBe(4942.56);
    expect(
      result[0]!.slices.find((s) => s.label === "Cost basis")?.amount,
    ).toBe(4942.56);
    expect(
      result[0]!.slices.find((s) => s.label === "Growth")?.amount,
    ).toBeCloseTo(7708.6 - 4942.56, 5);
    expect(result[0]!.ruleOf55).toBeNull();
    expect(result[0]!.ageThresholdStatus).toBeNull();
  });

  it("computes brokerage access from the per-account costBasis for an individually-owned account", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({
        institution: "UBS",
        accountType: "brokerage",
        taxType: "afterTax",
        subType: "ESPP",
        performanceAccountId: 8,
        ownerPersonId: 2,
        amount: 3979.81,
        accountLabel: "Sam ESPP (UBS)",
      }),
    ];
    const breakdown = computeTaxBucketBreakdown({ accounts }, people, [
      { id: 8, isActive: true, accountType: "brokerage", costBasis: "1500" },
    ]);

    const result = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 8,
          accountType: "brokerage",
          ownerPersonId: 2,
          isActive: true,
          separationDate: null,
          accountLabel: "Sam ESPP (UBS)",
          displayName: null,
          institution: "UBS",
        },
      ],
      jobLinks: [],
      rothBasisRows: [],
      people,
      currentDate: new Date("2026-01-01T00:00:00"),
    });

    const entry = result[0]!;
    expect(entry.costBasis).toBe(1500);
    expect(entry.slices.find((s) => s.label === "Cost basis")?.amount).toBe(
      1500,
    );
    expect(entry.slices.find((s) => s.label === "Growth")?.amount).toBeCloseTo(
      3979.81 - 1500,
      2,
    );
  });

  it("splits a brokerage's basis by amount when its rows make two entries, as the breakdown does", () => {
    // One account's rows under two owners are two parts: each takes its
    // rows' share ($2,000 × 3,000 / 4,000 and × 1,000 / 4,000), never the whole.
    const brokerageRow = (ownerPersonId: number, amount: number) =>
      account({
        accountType: "brokerage",
        taxType: "afterTax",
        performanceAccountId: 8,
        ownerPersonId,
        amount,
        accountLabel: "Shared brokerage",
      });
    const breakdown = computeTaxBucketBreakdown(
      { accounts: [brokerageRow(1, 3000), brokerageRow(2, 1000)] },
      people,
      [{ id: 8, isActive: true, accountType: "brokerage", costBasis: "2000" }],
    );
    const result = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 8,
          accountType: "brokerage",
          ownerPersonId: null,
          isActive: true,
          separationDate: null,
          accountLabel: "Shared brokerage",
          displayName: null,
          institution: "UBS",
        },
      ],
      jobLinks: [],
      rothBasisRows: [],
      people,
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(result.map((e) => [e.ownerPersonId, e.costBasis])).toEqual([
      [1, 1500],
      [2, 500],
    ]);
  });

  it("shares one Rule-of-55 resolution between the preTax and taxFree slices of the same 401k, derived from a dormant former employer", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({
        performanceAccountId: 1,
        ownerPersonId: 1,
        taxType: "preTax",
        amount: 200000,
      }),
      account({
        performanceAccountId: 1,
        ownerPersonId: 1,
        taxType: "taxFree",
        amount: 90000,
      }),
    ];
    const breakdown = computeTaxBucketBreakdown({ accounts }, people, []);

    const result = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 1,
          accountType: "401k",
          ownerPersonId: 1,
          isActive: true,
          separationDate: null, // no explicit date — derive from job link
          accountLabel: "Alex 401k (Fidelity)",
          displayName: null,
          institution: "Fidelity",
        },
      ],
      // Dormant former employer: ended long ago, well past 55.
      jobLinks: [
        {
          performanceAccountId: 1,
          endDate: new Date("2043-01-01T00:00:00"), // Alex turns 56 in 2043
          isSpeculative: false,
        },
      ],
      rothBasisRows: [
        {
          performanceAccountId: 1,
          ownerPersonId: 1,
          contributionBasis: 30000,
          conversionBasis: 0,
          latestConversionYear: null,
          conversionLayers: [],
          year: 2026,
          isSeeded: false,
          updatedAt: new Date("2026-01-01T00:00:00"),
        },
      ],
      people,
      currentDate: new Date("2050-01-01T00:00:00"), // long after separation — dormant plan
    });

    const preTax = result.find((r) => r.taxType === "preTax")!;
    const taxFree = result.find((r) => r.taxType === "taxFree")!;
    expect(preTax.ruleOf55?.eligible).toBe(true);
    expect(preTax.ruleOf55?.source).toBe("derived");
    expect(taxFree.ruleOf55?.eligible).toBe(true);
    // Both slices share the identical resolution — same separation year.
    expect(preTax.ruleOf55?.separationYear).toBe(
      taxFree.ruleOf55?.separationYear,
    );
    expect(preTax.slices[0]!.penaltyFree).toBe(true);
    expect(
      taxFree.slices.find((s) => s.label.startsWith("Basis"))?.penaltyFree,
    ).toBe(true);
  });

  it("marks Rule of 55 unknown when there's no separation data at all", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({ performanceAccountId: 1, ownerPersonId: 1, amount: 50000 }),
    ];
    const breakdown = computeTaxBucketBreakdown({ accounts }, people, []);

    const result = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 1,
          accountType: "401k",
          ownerPersonId: 1,
          isActive: true,
          separationDate: null,
          accountLabel: "Alex 401k (Fidelity)",
          displayName: null,
          institution: "Fidelity",
        },
      ],
      jobLinks: [], // no linked job at all
      rothBasisRows: [],
      people,
      currentDate: new Date("2026-01-01T00:00:00"),
    });

    expect(result[0]!.ruleOf55).toEqual({
      eligible: null,
      separationYear: null,
      source: "no_data",
      knownFutureSeparationYear: null,
    });
  });

  it("judges no age for an owner not among the people", () => {
    const accounts = [account({ ownerPersonId: 99, amount: 50000 })];
    const breakdown = computeTaxBucketBreakdown({ accounts }, people, []);
    const [entry] = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 1,
          accountType: "401k",
          ownerPersonId: 99,
          isActive: true,
          separationDate: null,
          accountLabel: "Old 401k (Fidelity)",
          displayName: null,
          institution: "Fidelity",
        },
      ],
      jobLinks: [],
      rothBasisRows: [],
      people,
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(entry).toMatchObject({
      ownerPersonId: 99,
      balance: 50000,
      slices: [],
      ruleOf55: null,
      ageThresholdStatus: null,
    });
    // Outside the accessible/locked split, called out as a joint one is.
    const { buckets, householdLocked } = buildBuckets([entry!]);
    expect(householdLocked).toBe(0);
    expect(buckets.get("traditional")?.excluded).toBe(50000);
  });

  it("keeps a brokerage's basis/growth split for an owner not among the people", () => {
    const accounts = [
      account({
        ownerPersonId: 99,
        amount: 30000,
        accountType: "brokerage",
        taxType: "afterTax",
      }),
    ];
    const breakdown = computeTaxBucketBreakdown({ accounts }, people, [
      { id: 1, isActive: true, accountType: "brokerage", costBasis: "20000" },
    ]);
    const [entry] = computeTaxBucketAnalysis({
      breakdown,
      performanceAccounts: [
        {
          id: 1,
          accountType: "brokerage",
          ownerPersonId: 99,
          isActive: true,
          separationDate: null,
          accountLabel: "Old Brokerage (Fidelity)",
          displayName: null,
          institution: "Fidelity",
        },
      ],
      jobLinks: [],
      rothBasisRows: [],
      people,
      currentDate: new Date("2026-01-01T00:00:00"),
    });
    expect(entry!.slices.map((s) => s.amount)).toEqual([20000, 10000]);
  });
});
