/**
 * OBBBA temporary senior deduction (One Big Beautiful Bill Act, 2025) —
 * $6,000/person 65+, tax years 2025-2028 only, phased out 6% of MAGI above
 * $150k MFJ / $75k otherwise, per person on the return's MAGI. Verified against IRS guidance + Tax
 * Foundation/Kiplinger reporting, 2026-09-02 (fully phased out at $250k MFJ
 * for one qualifying senior: 150000 + 6000/0.06 = 250000, matching the
 * commonly-cited figure).
 */
import { describe, it, expect } from "vitest";
import { computeObbbaSeniorDeduction } from "@/lib/pure/tax/return-deductions";

const BASE = {
  perPerson: 6000,
  phaseoutStart: 150000,
  phaseoutRate: 0.06,
  sunsetYear: 2028,
};

describe("computeObbbaSeniorDeduction", () => {
  it("returns the full per-person amount when MAGI is under the phaseout start", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 1,
        magi: { kind: "known", value: 100000 },
        year: 2026,
      }),
    ).toBe(6000);
  });

  it("scales linearly with seniorCount when under the phaseout start", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 2,
        magi: { kind: "known", value: 100000 },
        year: 2026,
      }),
    ).toBe(12000);
  });

  it("reduces by 6% of MAGI over the threshold", () => {
    // $50,000 over threshold * 6% = $3,000 reduction
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 1,
        magi: { kind: "known", value: 200000 },
        year: 2026,
      }),
    ).toBe(3000);
  });

  it("fully phases out at exactly $250,000 MAGI for one qualifying senior (MFJ)", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 1,
        magi: { kind: "known", value: 250000 },
        year: 2026,
      }),
    ).toBe(0);
  });

  it("never goes negative once MAGI exceeds the full-phaseout point", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 1,
        magi: { kind: "known", value: 1000000 },
        year: 2026,
      }),
    ).toBe(0);
  });

  it("phases each senior's amount out on its own: two are gone where one is", () => {
    // Schedule 1-A lines 35-37: 6% of the joint MAGI over $150,000 comes off
    // each person's $6,000, so two seniors are gone at $250,000 too.
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 2,
        magi: { kind: "known", value: 200000 },
        year: 2026,
      }),
    ).toBe(6000);
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 2,
        magi: { kind: "known", value: 250000 },
        year: 2026,
      }),
    ).toBe(0);
  });

  it("is $0 for a year after the sunset year", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 1,
        magi: { kind: "known", value: 100000 },
        year: 2029,
      }),
    ).toBe(0);
  });

  it("still applies in the last authorized year (sunsetYear itself)", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 1,
        magi: { kind: "known", value: 100000 },
        year: 2028,
      }),
    ).toBe(6000);
  });

  it("is $0 with no seniors", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 0,
        magi: { kind: "known", value: 100000 },
        year: 2026,
      }),
    ).toBe(0);
  });

  it("gives the full deduction for a known MAGI of $0 (known, not missing)", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 2,
        magi: { kind: "known", value: 0 },
        year: 2026,
      }),
    ).toBe(12000);
  });

  it("is $0 when MAGI is unknown (no prior-year MAGI — the plan's first year)", () => {
    expect(
      computeObbbaSeniorDeduction({
        ...BASE,
        seniorCount: 1,
        magi: { kind: "unknown" },
        year: 2026,
      }),
    ).toBe(0);
  });

  it("is $0 when any config figure is undefined (not seeded)", () => {
    expect(
      computeObbbaSeniorDeduction({
        seniorCount: 1,
        magi: { kind: "known", value: 100000 },
        perPerson: undefined,
        phaseoutStart: 150000,
        phaseoutRate: 0.06,
        sunsetYear: 2028,
        year: 2026,
      }),
    ).toBe(0);
    expect(
      computeObbbaSeniorDeduction({
        seniorCount: 1,
        magi: { kind: "known", value: 100000 },
        perPerson: 6000,
        phaseoutStart: 150000,
        phaseoutRate: 0.06,
        sunsetYear: undefined,
        year: 2026,
      }),
    ).toBe(0);
  });
});
