/** A contribution group's identity (its label, its own stored parent and its
 *  type key), and the name a card shows beside an overflow account's type. */
import { describe, it, expect } from "vitest";
import {
  contributionGroup,
  contributionSubTypeLabel,
} from "@/lib/pure/contributions/contribution-group";

const row = (o: Partial<Parameters<typeof contributionGroup>[0]>) => ({
  accountType: "brokerage",
  subType: null,
  label: null,
  parentCategory: "Portfolio",
  ...o,
});

describe("contributionGroup", () => {
  it("an unnamed brokerage is named by its stored parent, and each parent is its own group", () => {
    const portfolio = contributionGroup(row({}), null);
    const retirement = contributionGroup(
      row({ parentCategory: "Retirement" }),
      null,
    );
    expect(portfolio.label).toBe("Long Term Brokerage");
    expect(retirement.label).toBe("Retirement Brokerage");
    expect(portfolio.groupKey).not.toBe(retirement.groupKey);
  });

  it("the same label under two parents is two groups of one type key", () => {
    const a = contributionGroup(row({ label: "Kids" }), null);
    const b = contributionGroup(
      row({ label: "Kids", parentCategory: "Retirement" }),
      null,
    );
    expect([a.label, b.label]).toEqual(["Kids Brokerage", "Kids Brokerage"]);
    expect([a.parentCategory, b.parentCategory]).toEqual([
      "Portfolio",
      "Retirement",
    ]);
    expect(a.categoryKey).toBe(b.categoryKey);
    expect(a.groupKey).not.toBe(b.groupKey);
  });

  it("rows with the same label, parent and key share a group", () => {
    expect(contributionGroup(row({}), "Taxable").groupKey).toBe(
      contributionGroup(row({ label: "Other" }), "Taxable").groupKey,
    );
  });

  it("a linked account's name, then the row's label, come first", () => {
    const retirement = row({ parentCategory: "Retirement", label: "Kids" });
    expect(contributionGroup(retirement, "Vanguard Taxable").label).toBe(
      "Vanguard Taxable",
    );
    expect(contributionGroup(retirement, null).label).toBe("Kids Brokerage");
  });

  it("a sub-type with its own display keeps its label and is keyed by it", () => {
    const espp = contributionGroup(row({ subType: "ESPP" }), "X");
    expect(espp.label).toBe("ESPP");
    expect(espp.categoryKey).toBe("espp");
    const ira = contributionGroup(
      row({
        accountType: "ira",
        subType: "Rollover",
        parentCategory: "Retirement",
      }),
      "X",
    );
    expect(ira.label).toBe("IRA");
    expect(ira.categoryKey).toBe("ira");
  });

  it("a stored type this version doesn't know shows as itself", () => {
    expect(
      contributionGroup(row({ accountType: "future_type" }), "X"),
    ).toMatchObject({ label: "future_type", categoryKey: "future_type" });
  });
});

describe("contributionSubTypeLabel", () => {
  it("names an overflow account's own sub-type label, else its label, else its sub-type", () => {
    expect(contributionSubTypeLabel(row({ subType: "espp" }))).toBe("ESPP");
    expect(
      contributionSubTypeLabel(row({ subType: "ESPP", label: "Kids" })),
    ).toBe("ESPP");
    expect(contributionSubTypeLabel(row({ label: "Kids" }))).toBe("Kids");
    expect(contributionSubTypeLabel(row({ subType: "Other" }))).toBe("Other");
    expect(contributionSubTypeLabel(row({}))).toBeNull();
  });

  it("is null for a type that absorbs no overflow, or one this version doesn't know", () => {
    expect(
      contributionSubTypeLabel(
        row({ accountType: "401k", subType: "Rollover" }),
      ),
    ).toBeNull();
    expect(
      contributionSubTypeLabel(row({ accountType: "529", label: "Kids" })),
    ).toBeNull();
  });
});
