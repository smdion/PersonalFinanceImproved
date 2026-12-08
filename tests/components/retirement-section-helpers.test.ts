import { describe, it, expect } from "vitest";
import { wholeToDecimal } from "@/components/retirement/sections/helpers";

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
