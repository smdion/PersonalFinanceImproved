import { describe, it, expect } from "vitest";
import { columnYear } from "@/components/retirement-projection/table/column-year.model";
import { inColumn } from "@/components/retirement-projection/table/parts-shown.model";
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

function yearOf(rows: IndividualAccountYearBalance[]) {
  return {
    year: 2030,
    individualAccountBalances: rows,
    sliceTotals: sliceTotalsOfRows(rows),
    // eslint-disable-next-line no-restricted-syntax -- a year with only the fields columnYear reads
  } as unknown as EngineYearProjection;
}

const deflate = (v: number) => v;
const of401kTrad = inColumn("401k_trad");

describe("columnYear", () => {
  const ann = row({
    ownerPersonId: 1,
    balance: 50000,
    contribution: 10000,
    employerMatch: 2000,
    growth: 500,
  });
  const bo = row({
    ownerPersonId: 2,
    balance: 30000,
    contribution: 6000,
    employerMatch: 1000,
    growth: 300,
  });

  it("counts a person's own money in, not the household's", () => {
    const year = yearOf([ann, bo]);
    const annYear = columnYear({
      yearRow: year,
      personFilter: 1,
      keep: of401kTrad,
      deflate,
      balance: 50000,
      prev: null,
    });
    expect(annYear.displayContribution).toBe(12000);
    expect(annYear.boyBalance).toBe(37500);
    const household = columnYear({
      yearRow: year,
      personFilter: "all",
      keep: of401kTrad,
      deflate,
      balance: 80000,
      prev: null,
    });
    expect(household.displayContribution).toBe(19000);
    expect(household.boyBalance).toBe(60200);
  });

  it("counts a gap year's draw as money out of the column", () => {
    const drawn = row({
      ownerPersonId: 1,
      balance: 40000,
      growth: 2000,
      draw: { withdrawal: 9000 } as IndividualAccountYearBalance["draw"],
    });
    const result = columnYear({
      yearRow: yearOf([drawn]),
      personFilter: "all",
      keep: of401kTrad,
      deflate,
      balance: 40000,
      prev: { balance: 47000, year: 2029 },
    });
    expect(result.displayWithdrawal).toBe(9000);
    expect(result.displayChange).toBe(-7000);
  });

  it("counts the brokerage ramp as money in to the brokerage it lands in", () => {
    const brokerage = row({
      ownerPersonId: 1,
      name: "Brokerage",
      category: "brokerage",
      taxType: "afterTax",
      parentCategory: "Portfolio",
      balance: 6000,
      contribution: 6000,
      rampContribution: 1000,
    });
    const result = columnYear({
      yearRow: yearOf([brokerage]),
      personFilter: "all",
      keep: inColumn("brokerage"),
      deflate,
      balance: 6000,
      prev: null,
    });
    expect(result.displayContribution).toBe(6000);
    expect(result.boyBalance).toBe(0);
  });
});
