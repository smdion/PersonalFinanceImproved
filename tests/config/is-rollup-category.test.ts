/** A rollup row (Retirement, Portfolio) is a sum of the account-type categories. */
import { describe, expect, it } from "vitest";
import { isRollupCategory } from "@/lib/config/display-labels";

describe("isRollupCategory", () => {
  it("names the two rollups and no account-type category", () => {
    expect(isRollupCategory("Retirement")).toBe(true);
    expect(isRollupCategory("Portfolio")).toBe(true);
    expect(isRollupCategory("401k/IRA")).toBe(false);
    expect(isRollupCategory("Brokerage")).toBe(false);
  });
});
