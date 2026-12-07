/**
 * Tests for computeTaxBucketBreakdown — extracted from
 * build-engine-payload.ts so the Retirement engine and the Tax Buckets
 * analysis tool share one bucket-aggregation implementation.
 */
import { describe, it, expect } from "vitest";
import {
  computeTaxBucketBreakdown,
  unlinkedRowsWarning,
  type TaxBucketSnapshotAccount,
} from "@/lib/pure/accounts/tax-buckets/tax-buckets";

const people = [
  { id: 1, name: "Alex" },
  { id: 2, name: "Sam" },
];

/** Each row its own `portfolio_accounts.id`, as the loader gives it. */
let nextRowId = 0;

// Shaped after real household data verified live this session: a 401k with
// preTax rows split across Rollover/Employer Match sub-types plus a Roth
// (taxFree) sub-election in the same account, a joint Roth IRA split into
// two owner-scoped rows, and a jointly-owned (null ownerPersonId) brokerage.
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

describe("computeTaxBucketBreakdown", () => {
  it("sums preTax sub-type rows and the Roth sub-election into the right buckets", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({ amount: 595.46 }),
      account({ subType: "Rollover", amount: 92769.74 }),
      account({ subType: "Employer Match", amount: 24327.08 }),
      account({ taxType: "taxFree", amount: 92992.68 }),
    ];
    const result = computeTaxBucketBreakdown({ accounts }, people, []);

    expect(result.portfolioByTaxType.preTax).toBeCloseTo(
      595.46 + 92769.74 + 24327.08,
      2,
    );
    expect(result.portfolioByTaxType.taxFree).toBeCloseTo(92992.68, 2);
    // Sub-type rows merge under the parent's category in the breakdown, same
    // display-name-based merge as before extraction.
    expect(result.accountBreakdownByCategory["401k"]).toHaveLength(2); // one preTax entry (3 rows merged), one taxFree entry
  });

  it("keeps two same-named accounts of one owner apart, each with its own rows", () => {
    const first = account({ amount: 1000, performanceAccountId: 1 });
    const second = account({ amount: 2000, performanceAccountId: 2 });
    const third = account({ amount: 500, performanceAccountId: 1 });
    const result = computeTaxBucketBreakdown(
      { accounts: [first, second, third] },
      people,
      [],
    );

    expect(result.accountBreakdownByCategory["401k"]).toEqual([
      expect.objectContaining({
        amount: 1500,
        performanceAccountIds: [1],
        portfolioAccountIds: [
          first.portfolioAccountId,
          third.portfolioAccountId,
        ],
      }),
      expect.objectContaining({
        amount: 2000,
        performanceAccountIds: [2],
        portfolioAccountIds: [second.portfolioAccountId],
      }),
    ]);
    // The rollup merges on the same key: one entry per account.
    expect(result.accountRollup).toEqual([
      expect.objectContaining({ performanceAccountId: 1, amount: 1500 }),
      expect.objectContaining({ performanceAccountId: 2, amount: 2000 }),
    ]);
  });

  it("keeps same-named rows with no performance account apart across parents", () => {
    const retirement = account({ amount: 200, performanceAccountId: null });
    const portfolio = account({
      amount: 300,
      performanceAccountId: null,
      parentCategory: "Portfolio",
    });
    const result = computeTaxBucketBreakdown(
      { accounts: [portfolio, retirement] },
      people,
      [],
    );

    expect(
      result.accountBreakdownByCategory["401k"]!.map((e) => e.amount),
    ).toEqual([300, 200]);
    expect(result.accountRollup).toEqual([
      expect.objectContaining({
        amount: 200,
        portfolioAccountIds: [retirement.portfolioAccountId],
      }),
    ]);
  });

  it("keeps each row with no performance account its own part, whatever its name", () => {
    const linked = account({ amount: 1000 });
    const first = account({ amount: 200, performanceAccountId: null });
    const second = account({ amount: 300, performanceAccountId: null });
    const result = computeTaxBucketBreakdown(
      { accounts: [linked, first, second] },
      people,
      [],
    );

    expect(result.accountBreakdownByCategory["401k"]).toEqual([
      expect.objectContaining({ amount: 1000, performanceAccountIds: [1] }),
      expect.objectContaining({
        amount: 200,
        portfolioAccountIds: [first.portfolioAccountId],
      }),
      expect.objectContaining({
        amount: 300,
        portfolioAccountIds: [second.portfolioAccountId],
      }),
    ]);
    expect(result.accountRollup).toEqual([
      expect.objectContaining({ performanceAccountId: 1, amount: 1000 }),
      expect.objectContaining({ performanceAccountId: null, amount: 200 }),
      expect.objectContaining({ performanceAccountId: null, amount: 300 }),
    ]);
    expect(unlinkedRowsWarning(result.accountBreakdownByCategory)).toEqual([
      expect.stringMatching(/^2 snapshot rows aren't linked/),
    ]);
  });

  it("notes one row with no performance account, and none when every row is linked", () => {
    const linked = computeTaxBucketBreakdown(
      { accounts: [account({ amount: 1000 })] },
      people,
      [],
    );
    expect(unlinkedRowsWarning(linked.accountBreakdownByCategory)).toEqual([]);
    const one = computeTaxBucketBreakdown(
      {
        accounts: [
          account({ amount: 1000 }),
          account({ amount: 200, performanceAccountId: null }),
        ],
      },
      people,
      [],
    );
    expect(unlinkedRowsWarning(one.accountBreakdownByCategory)).toEqual([
      expect.stringMatching(/^1 snapshot row isn't linked/),
    ]);
  });

  it("splits a joint Roth IRA into two owner-scoped rollup entries", () => {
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
    const result = computeTaxBucketBreakdown({ accounts }, people, []);

    expect(result.portfolioByTaxType.taxFree).toBeCloseTo(290085.69, 2);
    const rollup = result.accountRollup;
    expect(rollup).toHaveLength(2);
    const alex = rollup.find((r) => r.ownerPersonId === 1)!;
    const sam = rollup.find((r) => r.ownerPersonId === 2)!;
    expect(alex.amount).toBeCloseTo(188268.24, 2);
    expect(alex.performanceAccountId).toBe(5);
    expect(sam.amount).toBeCloseTo(101817.45, 2);

    // accountBreakdownByCategory used to merge on (name, taxType) only, so
    // these two identically-labeled
    // "IRA (Vanguard)" rows from different owners collapsed into ONE entry,
    // silently keeping only Alex's ownerPersonId — this feeds
    // build-engine-payload.ts's individualAccounts directly (the engine's
    // per-owner eligibility data), so a wrong owner here means Rule of 55 /
    // 59½ gating resolves the wrong person's access for Sam's half of the
    // money. Owner is now part of the merge key: two separate entries.
    const breakdown = result.accountBreakdownByCategory["ira"];
    expect(breakdown).toHaveLength(2);
    const alexEntry = breakdown!.find((e) => e.ownerPersonId === 1)!;
    const samEntry = breakdown!.find((e) => e.ownerPersonId === 2)!;
    expect(alexEntry.amount).toBeCloseTo(188268.24, 2);
    expect(samEntry.amount).toBeCloseTo(101817.45, 2);
  });

  it("keeps a jointly-owned (null ownerPersonId) account in the rollup without a person attribution", () => {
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
    const result = computeTaxBucketBreakdown({ accounts }, people, []);

    expect(result.portfolioByTaxType.afterTax).toBeCloseTo(7708.6, 2);
    expect(result.accountRollup).toHaveLength(1);
    expect(result.accountRollup[0]!.ownerPersonId).toBeNull();
    // Joint balance still attributed to both people equally for ownership fractions.
    expect(result.ownershipByPerson[1]?.brokerage).toBeCloseTo(0.5, 5);
    expect(result.ownershipByPerson[2]?.brokerage).toBeCloseTo(0.5, 5);
  });

  it("keeps two people with the same name apart, by person id", () => {
    const twins = [
      { id: 1, name: "Alex" },
      { id: 2, name: "Alex" },
    ];
    const brokerage = (ownerPersonId: number, amount: number) =>
      account({
        institution: "Vanguard",
        accountType: "brokerage",
        taxType: "afterTax",
        performanceAccountId: 6 + ownerPersonId,
        ownerPersonId,
        amount,
        accountLabel: "Brokerage (Vanguard)",
      });
    const accounts = [brokerage(1, 3000), brokerage(2, 1000)];
    const result = computeTaxBucketBreakdown({ accounts }, twins, []);

    expect(result.portfolioTotal).toBe(4000);
    expect(result.ownershipByPerson[1]?.brokerage).toBeCloseTo(0.75, 5);
    expect(result.ownershipByPerson[2]?.brokerage).toBeCloseTo(0.25, 5);
    expect(result.ownershipByPerson[1]?._overall).toBeCloseTo(0.75, 5);
    expect(result.accountOwnersByCategory.brokerage).toBe("Alex + Alex");
  });

  it("keeps a joint balance in the total before any people exist", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({
        institution: "Vanguard",
        accountType: "brokerage",
        taxType: "afterTax",
        performanceAccountId: 6,
        ownerPersonId: null,
        amount: 5000,
        accountLabel: "Long Term Brokerage (Vanguard)",
      }),
    ];
    const result = computeTaxBucketBreakdown({ accounts }, [], []);
    expect(result.portfolioTotal).toBe(5000);
    expect(result.ownershipByPerson.joint?.brokerage).toBe(1);
  });

  describe("cost basis — each account's own", () => {
    const brokerage = (
      id: number,
      amount: number,
      parentCategory: string,
      extra: Partial<TaxBucketSnapshotAccount> = {},
    ) =>
      account({
        accountType: "brokerage",
        taxType: "afterTax",
        performanceAccountId: id,
        amount,
        parentCategory,
        ownerPersonId: null,
        accountLabel: `Brokerage ${id}`,
        ...extra,
      });
    const perf = (id: number, costBasis: string, isActive = true) => ({
      id,
      isActive,
      accountType: "brokerage",
      costBasis,
    });

    it("totals and by-category basis are the accounts' own, not shared out by balance", () => {
      // A Retirement brokerage (28% basis) and a Portfolio one (55%).
      const result = computeTaxBucketBreakdown(
        {
          accounts: [
            brokerage(7, 18174.42, "Retirement"),
            brokerage(6, 8931.21, "Portfolio"),
          ],
        },
        people,
        [
          perf(7, "5177.68"),
          perf(6, "4942.56"),
          // Inactive and non-basis-tracking accounts don't count.
          perf(8, "999", false),
          { id: 9, isActive: true, accountType: "401k", costBasis: "111" },
        ],
      );
      expect(result.portfolioByTaxType.afterTaxBasis).toBeCloseTo(10120.24, 2);
      expect(
        result.portfolioByTaxTypeByParentCat.Retirement!.afterTaxBasis,
      ).toBeCloseTo(5177.68, 2);
      expect(
        result.portfolioByTaxTypeByParentCat.Portfolio!.afterTaxBasis,
      ).toBeCloseTo(4942.56, 2);
      expect(
        result.accountBreakdownByCategory.brokerage!.map((e) => e.costBasis),
      ).toEqual([5177.68, 4942.56]);
      const brok = result.portfolioByAccount.brokerage;
      expect(brok.structure).toBe("basis_tracking");
      expect(brok.structure === "basis_tracking" && brok.basis).toBeCloseTo(
        10120.24,
        2,
      );
    });

    it("a $0 basis is a known basis (it doesn't send the household to the estimate)", () => {
      const result = computeTaxBucketBreakdown(
        {
          accounts: [
            brokerage(7, 18174.42, "Retirement"),
            brokerage(8, 0, "Retirement", { accountLabel: "ESPP" }),
          ],
        },
        people,
        [perf(7, "5177.68"), perf(8, "0")],
      );
      expect(
        result.accountBreakdownByCategory.brokerage!.map((e) => e.costBasis),
      ).toEqual([5177.68, 0]);
    });

    it("an account's sub-type rows are one part, holding its whole basis", () => {
      const result = computeTaxBucketBreakdown(
        {
          accounts: [
            brokerage(7, 3000, "Retirement", { accountLabel: "A" }),
            brokerage(7, 1000, "Retirement", {
              subType: "ESPP",
              accountLabel: "B",
            }),
          ],
        },
        people,
        [perf(7, "2000")],
      );
      // Each row's share by amount ($1,500 and $500), on one entry: the
      // engine keys a part by its account, whatever each row is named.
      expect(
        result.accountBreakdownByCategory.brokerage!.map((e) => e.costBasis),
      ).toEqual([2000]);
    });

    it.each(["ira", "401k", "hsa"] as const)(
      "a %s row linked to a brokerage account counts none of its basis",
      (accountType) => {
        // The account's type changed after the snapshot booked its row: the
        // row's own category keeps no basis. The brokerage row keeps its share
        // by amount ($2,000 × 3,000 / 4,000); the other $500 is no one's.
        const result = computeTaxBucketBreakdown(
          {
            accounts: [
              brokerage(7, 3000, "Retirement"),
              account({
                accountType,
                taxType: accountType === "hsa" ? "hsa" : "preTax",
                performanceAccountId: 7,
                amount: 1000,
                accountLabel: "Booked elsewhere",
              }),
            ],
          },
          people,
          [perf(7, "2000")],
        );
        expect(result.portfolioByTaxType.afterTaxBasis).toBe(1500);
        expect(
          result.portfolioByTaxTypeByParentCat.Retirement!.afterTaxBasis,
        ).toBe(1500);
        expect(
          result.accountBreakdownByCategory.brokerage!.map((e) => e.costBasis),
        ).toEqual([1500]);
        expect(
          result.accountBreakdownByCategory[accountType]!.map(
            (e) => e.costBasis,
          ),
        ).toEqual([undefined]);
      },
    );

    it("an account with no row in the snapshot contributes no basis", () => {
      const result = computeTaxBucketBreakdown(
        { accounts: [brokerage(7, 1000, "Retirement")] },
        people,
        [perf(7, "400"), perf(12, "5000")],
      );
      expect(result.portfolioByTaxType.afterTaxBasis).toBeCloseTo(400, 2);
    });
  });

  it("excludes accounts outside the engine-relevant parentCategory set", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({ amount: 1000, parentCategory: "SomeOtherCategory" }),
    ];
    const result = computeTaxBucketBreakdown({ accounts }, people, []);
    expect(result.portfolioByTaxType.preTax).toBe(0);
  });

  it("leaves out the rows of an account type this version doesn't know", () => {
    const accounts: TaxBucketSnapshotAccount[] = [
      account({ amount: 1000 }),
      // Its own type is unknown, but it counts as its primary row's 401k.
      account({ amount: 200, subType: "Rollover", accountType: "future_type" }),
      account({
        amount: 500,
        accountType: "future_type",
        performanceAccountId: 9,
      }),
      account({ amount: 70, subType: "Rollover", performanceAccountId: 9 }),
    ];
    const result = computeTaxBucketBreakdown({ accounts }, people, []);
    expect(result.portfolioByTaxType.preTax).toBe(1200);
    expect(result.portfolioTotal).toBe(1200);
    expect(Object.keys(result.accountBreakdownByCategory)).toEqual(["401k"]);
    expect(result.accountRollup.map((e) => e.amount)).toEqual([1200]);
  });

  it("returns all-zero buckets for a null snapshot", () => {
    const result = computeTaxBucketBreakdown(null, people, []);
    expect(result.portfolioByTaxType).toEqual({
      preTax: 0,
      taxFree: 0,
      hsa: 0,
      afterTax: 0,
      afterTaxBasis: 0,
    });
    expect(result.accountRollup).toEqual([]);
  });

  describe("a row whose tax type doesn't fit its account type", () => {
    it("counts a 401(k) row marked after-tax as Traditional, in the buckets and the entry", () => {
      const result = computeTaxBucketBreakdown(
        { accounts: [account({ taxType: "afterTax", amount: 1000 })] },
        people,
        [],
      );
      expect(result.portfolioByTaxType).toMatchObject({
        preTax: 1000,
        afterTax: 0,
      });
      expect(result.portfolioByAccount["401k"]).toMatchObject({
        traditional: 1000,
        roth: 0,
      });
      expect(
        result.accountBreakdownByCategory["401k"]!.map((e) => e.taxType),
      ).toEqual(["preTax"]);
      expect(result.accountRollup.map((e) => e.taxType)).toEqual(["preTax"]);
    });

    it("counts a brokerage row marked pre-tax as after-tax", () => {
      const result = computeTaxBucketBreakdown(
        {
          accounts: [
            account({
              accountType: "brokerage",
              taxType: "preTax",
              amount: 500,
              performanceAccountId: 9,
            }),
          ],
        },
        people,
        [],
      );
      expect(result.portfolioByTaxType).toMatchObject({
        preTax: 0,
        afterTax: 500,
      });
    });

    it("books a sub-type row by its account's category, not the row's own", () => {
      const result = computeTaxBucketBreakdown(
        {
          accounts: [
            account({ amount: 100 }),
            account({
              subType: "Rollover",
              accountType: "brokerage",
              taxType: "preTax",
              amount: 200,
            }),
          ],
        },
        people,
        [],
      );
      expect(result.portfolioByTaxType).toMatchObject({
        preTax: 300,
        afterTax: 0,
      });
    });

    it("joins a mistyped row to its account's part of the booked type", () => {
      const result = computeTaxBucketBreakdown(
        {
          accounts: [
            account({ amount: 100 }),
            account({ taxType: "afterTax", amount: 50 }),
          ],
        },
        people,
        [],
      );
      expect(result.accountBreakdownByCategory["401k"]).toHaveLength(1);
      expect(result.accountBreakdownByCategory["401k"]![0]).toMatchObject({
        taxType: "preTax",
        amount: 150,
      });
    });
  });
});
