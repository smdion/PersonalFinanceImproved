/**
 * A lump sum lands in its year whichever phase's list holds it: the
 * Brokerage page sends every planned deposit as an accumulation lump sum,
 * and a Retirement-page lump sum stays in the decumulation list when the
 * retirement year moves. Household: tests/pure/fixtures/two-person-household.ts
 * (flat 0% returns), retiring in 2028; its Portfolio brokerage is never drawn.
 */
import { describe, expect, it } from "vitest";
import { calculateProjection } from "@/lib/pure/engine";
import type { ProjectionInput } from "@/lib/pure/engine/types";
import { plannedEventFlows } from "@/app/(dashboard)/brokerage/planned-event-flows";
import { acct, household } from "../fixtures/two-person-household";

const brokerage = {
  ...acct("Ann brokerage", "brokerage", 50_000, 1, "afterTax"),
  parentCategory: "Portfolio",
  startingBasis: 50_000,
};

function brokerageByYear(changes: Partial<ProjectionInput>) {
  const input = household(
    [acct("Roth IRA", "ira", 1_000_000, 1, "taxFree"), brokerage],
    { retirementYear: 2028, ...changes },
  );
  return new Map(
    calculateProjection(input).projectionByYear.map((y) => [
      y.year,
      y.individualAccountBalances.find((a) => a.name === "Ann brokerage")!
        .balance,
    ]),
  );
}

const deposit = {
  amount: 10_000,
  targetAccount: "brokerage" as const,
  targetParentCategory: "Portfolio" as const,
};

describe("a lump sum lands in its year, whichever phase's list holds it", () => {
  const without = brokerageByYear({});

  it("a Brokerage-page deposit dated in a retirement year (2029) adds 10,000 from 2029 on", () => {
    const { accumulationOverrides } = plannedEventFlows([
      {
        id: "d1",
        year: "2029",
        amount: "10000",
        targetAccount: "brokerage",
        targetAccountName: "",
        targetOwnerName: "",
        taxType: "",
        label: "Gift",
        targetPerformanceAccountId: null,
        targetOwnerPersonId: null,
      },
    ]);
    const withDeposit = brokerageByYear({ accumulationOverrides });
    expect(withDeposit.get(2028)! - without.get(2028)!).toBeCloseTo(0, 2);
    expect(withDeposit.get(2029)! - without.get(2029)!).toBeCloseTo(10_000, 2);
    expect(withDeposit.get(2030)! - without.get(2030)!).toBeCloseTo(10_000, 2);
  });

  it("a decumulation-list lump sum dated in a working year (2027) adds 10,000 from 2027 on", () => {
    const withDeposit = brokerageByYear({
      decumulationOverrides: [{ year: 2027, lumpSums: [deposit] }],
    });
    expect(withDeposit.get(2026)! - without.get(2026)!).toBeCloseTo(0, 2);
    expect(withDeposit.get(2027)! - without.get(2027)!).toBeCloseTo(10_000, 2);
    // Once only: the later years hold the same 10,000.
    expect(withDeposit.get(2028)! - without.get(2028)!).toBeCloseTo(10_000, 2);
  });
});
