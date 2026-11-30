import { describe, expect, it } from "vitest";
import { keptShare } from "@/lib/pure/contributions/kept-share";

describe("keptShare", () => {
  it("is the capped money over the configured money: 23,500 of 30,000 is 47/60", () => {
    expect(keptShare({ annual: 30_000, cappedAnnual: 23_500 })).toBe(
      23_500 / 30_000,
    );
  });

  it("is exactly 1 for a row its caps don't cut", () => {
    expect(keptShare({ annual: 12_345.67, cappedAnnual: 12_345.67 })).toBe(1);
  });

  it("is 1 for a row with no configured money", () => {
    expect(keptShare({ annual: 0, cappedAnnual: 0 })).toBe(1);
  });
});
