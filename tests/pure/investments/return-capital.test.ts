/** A year's Simple Dietz capital, its state, and what linking reads. Invented figures. */
import { describe, it, expect } from "vitest";
import {
  linkableReturn,
  linkableRollupReturn,
  returnCapital,
  returnCapitalState,
  rollupFlows,
} from "@/lib/pure/investments/return-capital";

const flows = (v: {
  B: number;
  C?: number;
  D?: number;
  F?: number;
  R?: number;
}) => ({
  beginningBalance: v.B,
  totalContributions: v.C ?? 0,
  distributions: v.D ?? 0,
  fees: v.F ?? 0,
  rollovers: v.R ?? 0,
});

describe("returnCapital", () => {
  it("is the start balance plus half the net flows", () => {
    // 10,000 + (2,000 + 1,000 − 600 − 400) / 2 = 11,000.
    expect(
      returnCapital(flows({ B: 10_000, C: 2_000, R: 1_000, D: 600, F: 400 })),
    ).toBe(11_000);
    // 1,000 − 5,000 / 2 = −1,500.
    expect(returnCapital(flows({ B: 1_000, D: 5_000 }))).toBe(-1_500);
  });
});

describe("returnCapitalState", () => {
  it("names capital at zero and below zero", () => {
    expect(returnCapitalState(flows({ B: 1_000, D: 2_000 }))).toBe(
      "zeroCapital",
    );
    expect(returnCapitalState(flows({ B: 1_000, D: 5_000 }))).toBe(
      "belowZeroCapital",
    );
    expect(returnCapitalState(flows({ B: 1_000 }))).toBe("measured");
  });

  it("reads the flows, not the gain: a zero gain on capital below zero is still named", () => {
    expect(returnCapitalState(flows({ B: 0, D: 1_000 }))).toBe(
      "belowZeroCapital",
    );
  });
});

describe("rollupFlows", () => {
  it("names a rollup's flows as the stored columns", () => {
    expect(
      rollupFlows({
        beginBal: 100,
        contribs: 20,
        distributions: 5,
        fees: 1,
        rollovers: 3,
      }),
    ).toEqual(flows({ B: 100, C: 20, D: 5, F: 1, R: 3 }));
  });
});

describe("linkableReturn", () => {
  it("leaves out a year whose capital isn't above zero", () => {
    expect(linkableReturn(flows({ B: 1_000, D: 5_000 }), -2.5)).toBeNull();
    expect(linkableReturn(flows({ B: 1_000, D: 2_000 }), null)).toBeNull();
    expect(linkableReturn(flows({ B: 0, D: 1_000 }), 0)).toBeNull();
  });

  it("keeps a year on capital above zero as stored, whatever the signs of gain and return", () => {
    // A stored 5% kept after its gain was edited to a loss: still measured.
    expect(linkableReturn(flows({ B: 10_000 }), 0.05)).toBe(0.05);
    expect(linkableReturn(flows({ B: 10_000 }), -0.05)).toBe(-0.05);
  });

  it("reads a summed year's rollup the same way", () => {
    const year = {
      beginBal: 1_000,
      contribs: 0,
      distributions: 5_000,
      fees: 0,
      rollovers: 0,
    };
    expect(linkableRollupReturn({ ...year, returnPct: -2.5 })).toBeNull();
    expect(
      linkableRollupReturn({ ...year, distributions: 0, returnPct: 0.1 }),
    ).toBe(0.1);
  });
});
