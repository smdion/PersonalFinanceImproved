/** The account balances a set of account-part records holds. */
import { describe, expect, it } from "vitest";
import { accountBalancesOf } from "@/lib/pure/accounts/account-balances-of";
import { taxBucketsOf } from "@/lib/pure/accounts/tax-buckets-of";

const record = (
  category: "401k" | "403b" | "ira" | "hsa" | "brokerage",
  taxType: string,
  balance: number,
  costBasis?: number,
) => ({
  category,
  taxType,
  balance,
  ...(costBasis != null ? { costBasis } : {}),
});

describe("accountBalancesOf", () => {
  const records = [
    record("401k", "preTax", 1000.1),
    record("401k", "preTax", 2000.2),
    record("401k", "taxFree", 500),
    record("ira", "taxFree", 300.3),
    record("hsa", "hsa", 400),
    record("brokerage", "afterTax", 900, 600),
    record("brokerage", "afterTax", 100.05, 100.05),
  ];

  it("sums each category by side, in whole cents, with a brokerage's basis", () => {
    const balances = accountBalancesOf(records);
    expect(balances["401k"]).toEqual({
      structure: "roth_traditional",
      traditional: 3000.3,
      roth: 500,
    });
    expect(balances.ira).toEqual({
      structure: "roth_traditional",
      traditional: 0,
      roth: 300.3,
    });
    expect(balances["403b"]).toEqual({
      structure: "roth_traditional",
      traditional: 0,
      roth: 0,
    });
    expect(balances.hsa).toEqual({ structure: "single_bucket", balance: 400 });
    expect(balances.brokerage).toEqual({
      structure: "basis_tracking",
      balance: 1000.05,
      basis: 700.05,
    });
  });

  it("gives the tax buckets each record's tax type books to", () => {
    expect(taxBucketsOf(accountBalancesOf(records))).toEqual({
      preTax: 3000.3,
      taxFree: 800.3,
      hsa: 400,
      afterTax: 1000.05,
      afterTaxBasis: 700.05,
    });
  });

  it("holds $0 in every category with no records", () => {
    expect(taxBucketsOf(accountBalancesOf([]))).toEqual({
      preTax: 0,
      taxFree: 0,
      hsa: 0,
      afterTax: 0,
      afterTaxBasis: 0,
    });
  });
});
