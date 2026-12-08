/**
 * Performance rows that name a gone row, as on a database without foreign-key
 * checks (lib/pure/investments/gone-rows.ts): read, left out where they can't
 * count, and named, never a throw.
 */
import { describe, expect, it } from "vitest";
import {
  goneOwnerNotes,
  ownerGroupKey,
  readablePerformanceRows,
} from "@/lib/pure/investments/gone-rows";
import { performanceAnnualRows } from "@/lib/pure/investments/performance-annual-rows";
import { household, perfLookups } from "../../helpers/performance-household";

const masters = [...perfLookups.values()].map((m) => ({
  ...m,
  ownerPersonId: 1 as number | null,
}));
const people = new Map([[1, "Alex"]]);

describe("readablePerformanceRows", () => {
  it("passes every row through with no note when nothing is gone", () => {
    const { accounts } = household();
    expect(readablePerformanceRows(accounts, masters, [], people)).toEqual({
      accounts,
      notes: [],
    });
  });

  it("leaves out a row whose performance account is gone or unset, and names it", () => {
    const { accounts, annual } = household();
    const rows = [
      ...accounts,
      { ...accounts[0]!, id: 7, performanceAccountId: 42, accountLabel: "Old" },
      {
        ...accounts[0]!,
        id: 8,
        performanceAccountId: null,
        accountLabel: "Loose",
      },
    ];
    const read = readablePerformanceRows(rows, masters, [], people);
    expect(read.accounts).toEqual(accounts);
    expect(read.notes).toEqual([
      expect.stringContaining('"Acme: Old"'),
      expect.stringContaining('"Acme: Loose"'),
    ]);
    // The rows left are the ones every stage reads without a throw.
    expect(() =>
      performanceAnnualRows(annual, read.accounts, perfLookups),
    ).not.toThrow();
  });

  it("names each account once whose stored owner isn't among the people", () => {
    const { accounts } = household();
    const read = readablePerformanceRows(
      accounts.map((a) =>
        a.performanceAccountId === 1 ? { ...a, ownerPersonId: 9 } : a,
      ),
      masters.map((m) => (m.id === 2 ? { ...m, ownerPersonId: 9 } : m)),
      [{ performanceAccountId: 1, ownerPersonId: 9 }],
      people,
    );
    expect(read.accounts).toHaveLength(3);
    // The account's own owner is gone; then a row of an account whose owner is there.
    expect(read.notes).toEqual([
      expect.stringMatching(/^Account "Acct 2" names an owner/),
      expect.stringMatching(/^A year row or Roth basis of "Acct 1"/),
    ]);
  });
});

describe("goneOwnerNotes", () => {
  it("names each account once whose owner isn't among the people, and no other", () => {
    const row = (label: string, ownerPersonId: number | null) => ({
      accountType: "401k",
      institution: "Acme",
      label,
      ownerPersonId,
    });
    expect(
      goneOwnerNotes(
        [row("A", 9), row("A", 9), row("B", 1), row("C", null), row("D", 8)],
        people,
      ),
    ).toEqual([
      expect.stringContaining('"A 401k (Acme)"'),
      expect.stringContaining('"D 401k (Acme)"'),
    ]);
  });
});

describe("ownerGroupKey", () => {
  it("groups a person by id, no owner as joint, and every gone owner as one", () => {
    const people = new Map([[1, "Alex"]]);
    expect(ownerGroupKey(1, people)).toBe(1);
    expect(ownerGroupKey(null, people)).toBe("joint");
    expect(ownerGroupKey(98, people)).toBe("gone");
    expect(ownerGroupKey(99, people)).toBe("gone");
  });
});
