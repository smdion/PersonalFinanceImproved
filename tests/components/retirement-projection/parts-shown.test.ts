import { describe, it, expect } from "vitest";
import {
  partsShown,
  shownTotal,
} from "@/components/retirement-projection/table/parts-shown.model";
import type { EngineYearProjection } from "@/lib/pure/engine/types";
import type { IndividualAccountYearBalance } from "@/lib/pure/accounts/account-balances.types";
import { sliceTotalsOfRows } from "../../fixtures/year-slices";

const row = (
  over: Partial<IndividualAccountYearBalance>,
): IndividualAccountYearBalance => ({
  accountKey: "acct:1" as IndividualAccountYearBalance["accountKey"],
  name: "401k",
  category: "401k",
  taxType: "preTax",
  parentCategory: "Retirement",
  balance: 0,
  contribution: 0,
  employerMatch: 0,
  growth: 0,
  ...over,
});

const rows = [
  row({
    ownerPersonId: 1,
    balance: 7000,
    growth: 700,
    draw: { withdrawal: 400 } as IndividualAccountYearBalance["draw"],
  }),
  row({ ownerPersonId: 2, balance: 3000, growth: 300 }),
  row({
    category: "ira",
    taxType: "taxFree",
    ownerPersonId: 1,
    balance: 500,
    growth: 50,
  }),
];

function yearOf(
  shown: IndividualAccountYearBalance[],
  sliced: IndividualAccountYearBalance[],
) {
  return {
    individualAccountBalances: shown,
    sliceTotals: sliceTotalsOfRows(sliced),
    // eslint-disable-next-line no-restricted-syntax -- a year with only the two fields partsShown reads
  } as unknown as EngineYearProjection;
}

describe("partsShown", () => {
  it("is every slice with no person filter, with or without account rows", () => {
    expect(partsShown(yearOf(rows, rows), undefined)).toHaveLength(2);
    expect(shownTotal(yearOf([], rows), undefined, "growth")).toBe(1050);
    expect(shownTotal(yearOf([], rows), undefined, "balance")).toBe(10500);
    expect(shownTotal(yearOf([], rows), undefined, "withdrawal")).toBe(400);
  });

  it("is the person's rows under a person filter, in slice shape", () => {
    const year = yearOf(rows, rows);
    expect(shownTotal(year, 1, "growth")).toBe(750);
    expect(shownTotal(year, 1, "balance")).toBe(7500);
    expect(shownTotal(year, 1, "withdrawal")).toBe(400);
    expect(shownTotal(year, 2, "withdrawal")).toBe(0);
  });

  it("narrows to the parts kept", () => {
    const year = yearOf([], rows);
    const of401k = (p: { category: string }) => p.category === "401k";
    expect(shownTotal(year, undefined, "growth", of401k)).toBe(1000);
    expect(shownTotal(year, undefined, "balance", of401k)).toBe(10000);
    expect(
      shownTotal(year, undefined, "growth", (p) => p.taxType === "taxFree"),
    ).toBe(50);
  });
});
