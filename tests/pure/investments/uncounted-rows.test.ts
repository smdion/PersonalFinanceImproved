/** A category row holding money that no account row of its year counts, in a
 *  year other account rows fill, is flagged; finalized, empty, rollup and
 *  account-less years' rows never are. */
import { describe, expect, it } from "vitest";
import { flagUncountedRows } from "@/lib/pure/investments/uncounted-rows";

type Row = Parameters<typeof flagUncountedRows>[0][number];
type Account = Parameters<typeof flagUncountedRows>[1][number];

const lookups = new Map([
  [1, { id: 1, accountType: "brokerage" as const }],
  [2, { id: 2, accountType: "401k" as const }],
]);

const account = (performanceAccountId: number, year: number): Account => ({
  id: performanceAccountId * 100 + year,
  year,
  performanceAccountId,
  institution: "Acme",
  accountLabel: `Acct ${performanceAccountId}`,
});

const row = (category: string, year: number, over: Partial<Row> = {}): Row => ({
  year,
  category,
  isFinalized: false,
  beginningBalance: 15000,
  totalContributions: 3000,
  yearlyGainLoss: 2000,
  endingBalance: 20000,
  employerContributions: 0,
  distributions: 0,
  fees: 0,
  rollovers: 0,
  ...over,
});

const flags = (rows: Row[], accounts: Account[]) =>
  flagUncountedRows(rows, accounts, lookups).map((r) => r.uncountedByAccounts);

describe("flagUncountedRows", () => {
  it("an open category row no account counts, in a year with other account rows", () => {
    expect(
      flags([row("HSA", 2032), row("Brokerage", 2032)], [account(1, 2032)]),
    ).toEqual([true, false]);
  });

  it("an unfinalized row in a finalized year is flagged; a finalized row isn't", () => {
    expect(
      flags(
        [row("HSA", 2030), row("401k/IRA", 2030, { isFinalized: true })],
        [account(1, 2030)],
      ),
    ).toEqual([true, false]);
  });

  it("a hand-entered row in a year with no account rows isn't flagged", () => {
    expect(flags([row("HSA", 2019)], [account(1, 2032)])).toEqual([false]);
  });

  it("a row with no money and a rollup row aren't flagged", () => {
    const zero = {
      beginningBalance: 0,
      totalContributions: 0,
      yearlyGainLoss: 0,
      endingBalance: 0,
    };
    expect(
      flags(
        [
          row("HSA", 2032, zero),
          row("Portfolio", 2032),
          row("Retirement", 2032),
        ],
        [account(2, 2032)],
      ),
    ).toEqual([false, false, false]);
  });
});
