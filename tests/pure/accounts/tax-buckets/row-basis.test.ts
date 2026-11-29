/** A snapshot row's share of its performance account's cost basis. */
import { describe, expect, it } from "vitest";
import { rowBasisOf } from "@/lib/pure/accounts/tax-buckets/row-basis";

const row = (
  category: "brokerage" | "ira",
  amount: number,
  performanceAccountId: number | null = 7,
) => ({ row: { performanceAccountId, amount }, category });
const brokerage = (costBasis: string | null, isActive = true) => ({
  id: 7,
  isActive,
  accountType: "brokerage",
  costBasis,
});

describe("rowBasisOf", () => {
  it("shares the account's basis by amount over its rows", () => {
    const rows = [row("brokerage", 3000), row("brokerage", 1000)];
    const basis = rowBasisOf(rows, [brokerage("2000")]);
    expect(rows.map(basis)).toEqual([1500, 500]);
  });

  it("gives a row whose own category keeps no basis none of it", () => {
    const rows = [row("brokerage", 3000), row("ira", 1000)];
    const basis = rowBasisOf(rows, [brokerage("2000")]);
    expect(rows.map(basis)).toEqual([1500, null]);
  });

  it("knows no basis with no account, an inactive one, or none entered", () => {
    const unlinked = row("brokerage", 1000, null);
    expect(rowBasisOf([unlinked], [brokerage("2000")])(unlinked)).toBeNull();
    const linked = row("brokerage", 1000);
    expect(rowBasisOf([linked], [brokerage("2000", false)])(linked)).toBeNull();
    expect(rowBasisOf([linked], [brokerage(null)])(linked)).toBeNull();
  });

  it("is a known $0 when the account's rows hold no money", () => {
    const empty = row("brokerage", 0);
    expect(rowBasisOf([empty], [brokerage("2000")])(empty)).toBe(0);
  });
});
