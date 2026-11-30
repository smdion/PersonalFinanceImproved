import { describe, it, expect } from "vitest";
import {
  inColumn,
  inTaxBucket,
  partsShown,
  paysSharedPart,
  rowsShown,
  shownTotal,
  specsShown,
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
    expect(partsShown(yearOf(rows, rows), "all")).toHaveLength(2);
    expect(shownTotal(yearOf([], rows), "all", "growth")).toBe(1050);
    expect(shownTotal(yearOf([], rows), "all", "balance")).toBe(10500);
    expect(shownTotal(yearOf([], rows), "all", "withdrawal")).toBe(400);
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
    expect(shownTotal(year, "all", "growth", of401k)).toBe(1000);
    expect(shownTotal(year, "all", "balance", of401k)).toBe(10000);
    expect(
      shownTotal(year, "all", "growth", (p) => p.taxType === "taxFree"),
    ).toBe(50);
  });
});

describe("rowsShown", () => {
  it("is every listed row with no person filter, else the person's", () => {
    const year = yearOf(rows, rows);
    expect(rowsShown(year, "all")).toEqual(rows);
    expect(rowsShown(year, 1).map((r) => r.balance)).toEqual([7000, 500]);
    expect(rowsShown(year, 3)).toEqual([]);
  });

  it("lists a joint row only with no person filter", () => {
    const year = yearOf([row({ balance: 900 })], []);
    expect(rowsShown(year, "all")).toHaveLength(1);
    expect(rowsShown(year, 1)).toEqual([]);
  });
});

describe("specsShown", () => {
  // Person 1 set up all but the second; the third pays person 2's account,
  // the fourth a joint one, the fifth both owners' parts.
  const specs = [
    { personId: 1, accountOwnerPersonIds: [1], name: "own" },
    { personId: 2, accountOwnerPersonIds: [2], name: "theirs" },
    { personId: 1, accountOwnerPersonIds: [2], name: "into theirs" },
    { personId: 1, accountOwnerPersonIds: [], name: "joint" },
    { personId: 1, accountOwnerPersonIds: [1, 2], name: "split" },
    { personId: 2, accountOwnerPersonIds: null, name: "unsettled" },
  ];
  const names = (shown: { name: string }[]) => shown.map((s) => s.name);

  it("is every spec with no person filter", () => {
    expect(specsShown(specs, "all")).toEqual(specs);
  });

  it("is the specs paying only the person's own parts, whoever set them up; a joint or split one shows under no person", () => {
    expect(names(specsShown(specs, 1))).toEqual(["own"]);
    expect(names(specsShown(specs, 2))).toEqual(["theirs", "into theirs"]);
  });

  it("knows when a split spec pays the person's part, or an unsettled one may", () => {
    expect(paysSharedPart(specs.slice(0, 5), 1)).toBe(true);
    expect(paysSharedPart(specs.slice(0, 4), 1)).toBe(false);
    expect(paysSharedPart(specs.slice(0, 5), 3)).toBe(false);
    expect(paysSharedPart([...specs.slice(0, 4), specs[5]!], 1)).toBe(true);
  });
});

describe("inColumn", () => {
  it("holds a part on the column's side of its account type, as the engine books its balance", () => {
    const of401kTrad = inColumn("401k_trad");
    expect(of401kTrad({ category: "401k", taxType: "preTax" })).toBe(true);
    expect(of401kTrad({ category: "401k", taxType: "afterTax" })).toBe(true);
    expect(of401kTrad({ category: "401k", taxType: "taxFree" })).toBe(false);
    expect(
      inColumn("401k_roth")({ category: "401k", taxType: "taxFree" }),
    ).toBe(true);
    expect(of401kTrad({ category: "ira", taxType: "preTax" })).toBe(false);
    expect(inColumn("hsa")({ category: "hsa", taxType: "hsa" })).toBe(true);
    expect(inColumn("hsa")({ category: "hsa", taxType: "preTax" })).toBe(true);
  });
});

describe("inTaxBucket", () => {
  it("holds a part in the bucket its tax type books to, as the bucket's balance counts it", () => {
    expect(inTaxBucket("hsa")({ category: "hsa", taxType: "hsa" })).toBe(true);
    expect(
      inTaxBucket("taxFree")({ category: "401k", taxType: "taxFree" }),
    ).toBe(true);
    expect(
      inTaxBucket("preTax")({ category: "401k", taxType: "taxFree" }),
    ).toBe(false);
    expect(
      inTaxBucket("preTax")({ category: "401k", taxType: "afterTax" }),
    ).toBe(true);
    expect(inTaxBucket("hsa")({ category: "hsa", taxType: "preTax" })).toBe(
      true,
    );
  });
});
