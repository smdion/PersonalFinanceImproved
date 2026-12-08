/** The HSA coverage an IRS limit reads. Invented rows only. */
import { describe, it, expect } from "vitest";
import {
  combinedCoverage,
  sharesHouseholdLimit,
} from "@/lib/pure/contributions/contribution-caps";

describe("combinedCoverage", () => {
  it("is Family when any coverage is, else the first one given", () => {
    expect(combinedCoverage(["self_only", "family"])).toBe("family");
    expect(combinedCoverage([null, "self_only"])).toBe("self_only");
    expect(combinedCoverage([null, null])).toBeNull();
    expect(combinedCoverage([])).toBeNull();
  });
});

describe("sharesHouseholdLimit", () => {
  it("is one shared limit when married with either spouse on Family", () => {
    expect(sharesHouseholdLimit("hsa", "MFJ", ["self_only", "family"])).toBe(
      true,
    );
  });

  it("is not shared for a single filer, with no Family, or for a type with no coverage variant", () => {
    expect(sharesHouseholdLimit("hsa", "Single", ["family"])).toBe(false);
    expect(sharesHouseholdLimit("hsa", "MFJ", ["self_only", null])).toBe(false);
    expect(sharesHouseholdLimit("401k", "MFJ", ["family"])).toBe(false);
  });
});
