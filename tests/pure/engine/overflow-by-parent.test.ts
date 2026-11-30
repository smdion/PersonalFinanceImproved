/** A working year's overflow by parent: built, scaled and totalled to the cent. */
import { describe, expect, it } from "vitest";
import {
  noOverflow,
  overflowByParent,
  overflowTotal,
  scaleOverflow,
} from "@/lib/pure/engine/overflow-by-parent";
import { isRetirementParent } from "@/lib/config/account-types";

describe("overflow by parent", () => {
  it("starts at nothing for either parent", () => {
    expect(noOverflow()).toEqual({ Retirement: 0, Portfolio: 0 });
    expect(overflowTotal(noOverflow())).toBe(0);
  });

  it("rounds each parent's part to the cent", () => {
    const overflow = overflowByParent((parent) =>
      isRetirementParent(parent) ? 100.004 : 50.006,
    );
    expect(overflow).toEqual({ Retirement: 100, Portfolio: 50.01 });
    expect(overflowTotal(overflow)).toBe(150.01);
  });

  it("scales each part on its own, as year 0's share and the rate ceiling do", () => {
    const overflow = overflowByParent((parent) =>
      isRetirementParent(parent) ? 1000 : 333.34,
    );
    expect(scaleOverflow(overflow, 0.5)).toEqual({
      Retirement: 500,
      Portfolio: 166.67,
    });
  });

  it("with one parent's overflow, its total is that part", () => {
    const overflow = scaleOverflow(
      overflowByParent((parent) => (isRetirementParent(parent) ? 1234.56 : 0)),
      0.25,
    );
    expect(overflowTotal(overflow)).toBe(308.64);
  });
});
