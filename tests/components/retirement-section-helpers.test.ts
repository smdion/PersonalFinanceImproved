import { describe, it, expect } from "vitest";
import {
  buildPercentPatch,
  wholeToDecimal,
} from "@/components/retirement/sections/helpers";
import { makeSettings } from "./fixtures/retirement-settings";

describe("wholeToDecimal", () => {
  it("converts a whole percent to its stored decimal", () => {
    expect(wholeToDecimal("4")).toBe("0.04");
    expect(wholeToDecimal("0")).toBe("0");
  });

  it("is null for text with no number, never 0", () => {
    expect(wholeToDecimal("")).toBeNull();
    expect(wholeToDecimal(".")).toBeNull();
  });
});

describe("buildPercentPatch", () => {
  it("sends the inflation rate only when it is the edit", () => {
    // A stored rate outside the save range must not refuse another field's save.
    const settings = makeSettings({ annualInflation: "0.3" });
    const other = buildPercentPatch(settings, "withdrawalRate", "4");
    expect(other).not.toHaveProperty("annualInflation");
    expect(other).toMatchObject({ withdrawalRate: "0.04" });
    const edit = buildPercentPatch(settings, "annualInflation", "2.5");
    expect(edit).toMatchObject({ annualInflation: "0.025" });
  });

  it("sends no stored value but the edit, so none outside its range can refuse the save", () => {
    const settings = makeSettings({
      ownRetirementAge: 15,
      ownEndAge: 130,
      returnAfterRetirement: "123.5",
      salaryAnnualIncrease: "9",
    });
    expect(buildPercentPatch(settings, "withdrawalRate", "4")).toEqual({
      personId: 1,
      profileId: 1,
      withdrawalRate: "0.04",
    });
  });
});
