/** The name a contribution card shows beside an overflow account's type. */
import { describe, it, expect } from "vitest";
import { contributionSubTypeLabel } from "@/lib/pure/contributions/contribution-group";

const row = (o: Partial<Parameters<typeof contributionSubTypeLabel>[0]>) => ({
  accountType: "brokerage",
  subType: null,
  label: null,
  ...o,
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
