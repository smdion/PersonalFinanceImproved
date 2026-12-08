import { describe, expect, it } from "vitest";
import { portfolioBreakdowns } from "@/lib/pure/net-worth/portfolio-breakdowns";

const peopleMap = new Map([
  [1, "Alex"],
  [2, "Sam"],
]);

const row = (
  overrides: Partial<Parameters<typeof portfolioBreakdowns>[0][number]>,
) => ({
  institution: "Fidelity",
  accountType: "401k",
  subType: null,
  taxType: "preTax" as const,
  performanceAccountId: 1,
  ownerPersonId: 1,
  amount: "100",
  ...overrides,
});

const performanceAccounts = [
  { id: 1, accountType: "401k", isActive: true },
  { id: 2, accountType: "brokerage", isActive: true },
  { id: 3, accountType: "ira", isActive: false },
];

describe("portfolioBreakdowns", () => {
  it("is null for a snapshot that holds no money", () => {
    expect(
      portfolioBreakdowns(
        [row({ amount: "0" })],
        performanceAccounts,
        peopleMap,
      ),
    ).toBeNull();
  });

  it("groups by account type, institution, person and tax bucket, largest first", () => {
    const result = portfolioBreakdowns(
      [
        row({ amount: "100" }),
        row({ taxType: "taxFree", amount: "50", ownerPersonId: 2 }),
        row({
          performanceAccountId: 2,
          accountType: "brokerage",
          taxType: "afterTax",
          institution: "Vanguard",
          amount: "300",
          ownerPersonId: null,
        }),
        row({ performanceAccountId: 3, accountType: "ira", amount: "25" }),
      ],
      performanceAccounts,
      peopleMap,
    )!;
    expect(result.portfolioTotal).toBe(475);
    expect(result.accountTypeRows.map((r) => r.amount)).toEqual([300, 150, 25]);
    expect(result.institutionRows).toEqual([
      { label: "Vanguard", amount: 300 },
      { label: "Fidelity", amount: 175 },
    ]);
    expect(result.personRows).toEqual([
      { label: "Joint", amount: 300 },
      { label: "Alex", amount: 125 },
      { label: "Sam", amount: 50 },
    ]);
    expect(result.personDetailRows.map((r) => r.amount)).toEqual([
      300, 125, 50,
    ]);
    expect(result.taxRows.map((r) => r.amount)).toEqual([300, 125, 50]);
    // Account 3 is closed, so it gets no bar.
    expect(result.activeAccounts.map((a) => a.id)).toEqual([2, 1]);
    expect(result.balanceByPerformanceId.get(1)).toBe(150);
    expect(result.maxBalance).toBe(300);
  });

  it("puts every owner not among the people in one row, with a note", () => {
    const result = portfolioBreakdowns(
      [row({ ownerPersonId: 98 }), row({ ownerPersonId: 99, amount: "50" })],
      performanceAccounts,
      peopleMap,
    )!;
    expect(result.personRows).toEqual([
      { label: "Owner not found", amount: 150 },
    ]);
    expect(result.ownerNotes).toHaveLength(1);
  });

  it("labels an account type this version doesn't know by its stored text", () => {
    const result = portfolioBreakdowns(
      [row({ performanceAccountId: null, accountType: "pension" })],
      performanceAccounts,
      peopleMap,
    )!;
    expect(result.accountTypeRows).toEqual([{ label: "pension", amount: 100 }]);
  });
});
