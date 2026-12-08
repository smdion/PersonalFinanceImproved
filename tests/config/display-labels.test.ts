/**
 * Tests for display-labels utility functions.
 * Covers wealthScoreTier, unresolvedLumpSumNote, withHsaCoverage and
 * emptyTaxBucketMap (tax-treatment-buckets).
 */
import { describe, it, expect } from "vitest";
import {
  unresolvedLumpSumNote,
  wealthScoreTier,
  withHsaCoverage,
} from "@/lib/config/display-labels";
import { emptyTaxBucketMap } from "@/lib/config/tax-treatment-buckets";

describe("emptyTaxBucketMap", () => {
  it("returns a zero-initialized tax bucket map", () => {
    const map = emptyTaxBucketMap();
    expect(map).toEqual({ preTax: 0, taxFree: 0, hsa: 0, afterTax: 0 });
  });

  it("returns a fresh object each call", () => {
    const a = emptyTaxBucketMap();
    const b = emptyTaxBucketMap();
    a.preTax = 999;
    expect(b.preTax).toBe(0);
  });
});

describe("wealthScoreTier", () => {
  it("returns PAW for score >= 2.0", () => {
    const result = wealthScoreTier(2.5);
    expect(result.tier).toBe("paw");
    expect(result.label).toContain("PAW");
    expect(result.shortLabel).toContain("PAW");
  });

  it("returns PAW at the 2.0 boundary", () => {
    const result = wealthScoreTier(2.0);
    expect(result.tier).toBe("paw");
  });

  it("returns AAW between the UAW and PAW bands", () => {
    const result = wealthScoreTier(1.5);
    expect(result.tier).toBe("aaw");
    expect(result.label).toContain("AAW");
    expect(result.shortLabel).toContain("AAW");
  });

  it("returns AAW just above one half", () => {
    expect(wealthScoreTier(0.51).tier).toBe("aaw");
    expect(wealthScoreTier(0.9).tier).toBe("aaw");
  });

  it("returns UAW at one half or less", () => {
    const result = wealthScoreTier(0.5);
    expect(result.tier).toBe("uaw");
    expect(result.label).toContain("UAW");
    expect(result.shortLabel).toContain("UAW");
  });

  it("returns UAW at zero", () => {
    const result = wealthScoreTier(0);
    expect(result.tier).toBe("uaw");
  });
});

describe("unresolvedLumpSumNote", () => {
  const brokerages = {
    amount: "$1,000.00",
    typeLabel: "Brokerage",
    sideLabel: null,
    parentLabel: "Portfolio",
  };

  it("words a gone account, with and without its saved name, and no side for a one-side type", () => {
    const gone = { year: 2030, reason: "accountGone" } as const;
    expect(unresolvedLumpSumNote(gone, brokerages)).toBe(
      "A lump sum of $1,000.00 in 2030 matches no single account: its saved account is gone. It is shared by balance among the Brokerage accounts in Portfolio.",
    );
    expect(
      unresolvedLumpSumNote(
        { ...gone, targetAccountName: "Old Brokerage" },
        brokerages,
      ),
    ).toContain('its saved account "Old Brokerage" is gone.');
  });

  it("words a name several accounts share", () => {
    expect(
      unresolvedLumpSumNote(
        {
          year: 2030,
          reason: "nameMatchesSeveral",
          targetAccountName: "IRA",
          label: "Gift",
        },
        {
          amount: "$1,000.00",
          typeLabel: "IRA",
          sideLabel: "Roth",
          parentLabel: "Retirement",
        },
      ),
    ).toBe(
      'Lump sum "Gift" of $1,000.00 in 2030 matches no single account: several accounts are named "IRA". It is shared by balance among the Roth IRA accounts in Retirement.',
    );
  });
});

describe("withHsaCoverage", () => {
  it("adds the row's stored coverage to the tax type label", () => {
    expect(withHsaCoverage("HSA", "family", "family")).toBe("HSA · Family");
    expect(withHsaCoverage("HSA", "self_only", "self_only")).toBe(
      "HSA · Self Only",
    );
  });

  it("keeps the label alone with no coverage, or one it has no label for", () => {
    expect(withHsaCoverage("HSA", null, null)).toBe("HSA");
    expect(withHsaCoverage("HSA", "unknown", "unknown")).toBe("HSA");
  });

  it("adds the Family limit when the limit is sized at Family and the row isn't", () => {
    expect(withHsaCoverage("HSA", "self_only", "family")).toBe(
      "HSA · Self Only (Family limit)",
    );
    expect(withHsaCoverage("HSA", null, "family")).toBe("HSA (Family limit)");
    expect(withHsaCoverage("HSA", "family", "family")).toBe("HSA · Family");
  });
});
