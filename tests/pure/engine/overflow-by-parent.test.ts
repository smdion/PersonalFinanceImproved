/** A working year's overflow by parent: built, scaled and totalled to the cent. */
import { describe, expect, it } from "vitest";
import {
  noOverflow,
  overflowByParent,
  overflowTotal,
  scaleOverflow,
  countedOverflow,
  scaleRetirementPart,
  trimOverflow,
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

  it("scales each part on its own, as year 0's share does", () => {
    const overflow = overflowByParent((parent) =>
      isRetirementParent(parent) ? 1000 : 333.34,
    );
    expect(scaleOverflow(overflow, 0.5)).toEqual({
      Retirement: 500,
      Portfolio: 166.67,
    });
  });

  it("the rate ceiling scales Retirement's part only", () => {
    expect(
      scaleRetirementPart({ Retirement: 1000, Portfolio: 333.34 }, 0.333),
    ).toEqual({ Retirement: 333, Portfolio: 333.34 });
  });

  it("counts Retirement's part from a dollar and Portfolio's from a cent", () => {
    expect(countedOverflow({ Retirement: 0.99, Portfolio: 0.01 })).toEqual({
      Retirement: 0,
      Portfolio: 0.01,
    });
    expect(countedOverflow({ Retirement: 1, Portfolio: 0 })).toEqual({
      Retirement: 1,
      Portfolio: 0,
    });
  });

  it("trims to a limit Retirement's part first, then Portfolio's, to the cent", () => {
    const overflow = { Retirement: 300, Portfolio: 500 };
    expect(trimOverflow(overflow, 1000)).toEqual(overflow);
    expect(trimOverflow(overflow, 600)).toEqual({
      Retirement: 100,
      Portfolio: 500,
    });
    expect(trimOverflow(overflow, 400)).toEqual({
      Retirement: 0,
      Portfolio: 400,
    });
    expect(trimOverflow(overflow, 0)).toEqual({ Retirement: 0, Portfolio: 0 });
    expect(trimOverflow({ Retirement: 0.01, Portfolio: 0.02 }, 0.02)).toEqual({
      Retirement: 0,
      Portfolio: 0.02,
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
