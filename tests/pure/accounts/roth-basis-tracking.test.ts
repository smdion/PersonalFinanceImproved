/**
 * Tests for roth-basis-tracking.ts (v0.7.8 follow-up — tracked Roth basis
 * draw-down). Per the design decision doc's acceptance criteria: basis
 * never negative/over-balance, conservation (basis + growth sums to the
 * withdrawal), and the full-distribution equivalence invariant against
 * early-access.ts's balance-slicing predicates (the anti-drift guard for
 * Q3 — drawFromBasis must agree with the predicates it's the flow-dual of,
 * not just look plausible on its own).
 */
import { describe, it, expect } from "vitest";
import {
  initRothBasisState,
  accrueContributionBasis,
  addConversionBasis,
  recapturedConversions,
  conversionsInClockTaken,
  drawFromBasis,
  applyBasisDraw,
  clampBasisToBalance,
  type RothBasisState,
} from "@/lib/pure/accounts/roth-basis-tracking";
import {
  conversionBasisOf,
  conversionLayersOf,
  computeRothIraAccess,
  computeEmployerPlanRothAccess,
} from "@/lib/pure/accounts/early-access";

describe("initRothBasisState", () => {
  it("seeds an all-zero state when there is no account_basis row", () => {
    const state = initRothBasisState(null, 2026);
    expect(state).toEqual({
      contributionBasis: 0,
      conversionLayers: [],
      sourceYear: null,
      isSeeded: false,
      stale: false,
    });
  });

  it("carries the snapshot values and flags a stale (pre-projection) source year", () => {
    const state = initRothBasisState(
      {
        year: 2020,
        contributionBasis: 40000,
        conversionBasis: 5000,
        latestConversionYear: 2019,
        isSeeded: false,
        updatedAt: new Date("2020-06-01"),
      },
      2026,
    );
    expect(state.contributionBasis).toBe(40000);
    expect(conversionBasisOf(state)).toBe(5000);
    expect(state.sourceYear).toBe(2020);
    expect(state.stale).toBe(true); // 2020 < 2026
  });

  it("does not flag stale when the source year is the projection start year or later", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 10000,
        conversionBasis: 0,
        latestConversionYear: null,
        isSeeded: true,
        updatedAt: new Date("2026-01-01"),
      },
      2026,
    );
    expect(state.stale).toBe(false);
    expect(state.isSeeded).toBe(true);
  });
});

describe("accrueContributionBasis", () => {
  it("adds this year's contribution to the running total", () => {
    const state = initRothBasisState(null, 2026);
    const next = accrueContributionBasis(state, 7000);
    expect(next.contributionBasis).toBe(7000);
    // Original state untouched.
    expect(state.contributionBasis).toBe(0);
  });

  it("is a no-op for a zero or negative contribution", () => {
    const state = accrueContributionBasis(initRothBasisState(null, 2026), 0);
    expect(state.contributionBasis).toBe(0);
  });

  it("accumulates across multiple years", () => {
    let state = initRothBasisState(null, 2026);
    state = accrueContributionBasis(state, 7000);
    state = accrueContributionBasis(state, 7500);
    expect(state.contributionBasis).toBe(14500);
  });
});

describe("drawFromBasis — basis_first (Roth IRA)", () => {
  it("draws contribution basis before conversion basis before growth", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 20000,
        conversionBasis: 10000,
        latestConversionYear: 2022,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    const draw = drawFromBasis({
      state,
      orderingRule: "basis_first",
      balanceBeforeWithdrawal: 100000,
      withdrawal: 25000,
    });
    expect(draw.contributionDrawn).toBe(20000);
    expect(draw.conversionDrawn).toBe(5000);
    expect(draw.growthDrawn).toBe(0);
    // Conservation.
    expect(
      draw.contributionDrawn + draw.conversionDrawn + draw.growthDrawn,
    ).toBe(25000);
  });

  it("draws only growth once basis is exhausted", () => {
    const state = initRothBasisState(null, 2026); // no basis at all
    const draw = drawFromBasis({
      state,
      orderingRule: "basis_first",
      balanceBeforeWithdrawal: 50000,
      withdrawal: 10000,
    });
    expect(draw.contributionDrawn).toBe(0);
    expect(draw.conversionDrawn).toBe(0);
    expect(draw.growthDrawn).toBe(10000);
  });

  it("full-distribution equivalence: matches computeRothIraAccess's non-growth (basis) slices when not age-qualified", () => {
    // Scoped to the under-59½ case deliberately: once age-qualified, growth
    // ALSO becomes taxFree in computeRothIraAccess (a different question —
    // "is this now qualified" — from "how much of it is basis"), which
    // would inflate a blanket "sum of taxFree slices" comparison for an
    // unrelated reason. The invariant that actually matters — and the one
    // this guards against drifting — is basis tracking agreeing with the
    // predicate's own basis slices specifically.
    const contributionBasis = 20000;
    const conversionBasis = 10000;
    const balance = 100000;
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis,
        conversionBasis,
        latestConversionYear: 2022,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    const draw = drawFromBasis({
      state,
      orderingRule: "basis_first",
      balanceBeforeWithdrawal: balance,
      withdrawal: balance, // full distribution
    });
    const slices = computeRothIraAccess({
      balance,
      currentAge: 40, // under 59½
      currentYear: 2026,
      contributionBasis,
      conversionLayers: [{ year: 2022, amount: conversionBasis }],
    });
    const basisSlices = slices.filter((s) => s.label !== "Growth");
    const basisSliceTotal = basisSlices.reduce((s, x) => s + x.amount, 0);
    expect(draw.contributionDrawn + draw.conversionDrawn).toBe(basisSliceTotal);
    expect(basisSlices.every((s) => s.taxFree)).toBe(true);
  });
});

describe("drawFromBasis — pro_rata (401k/403b Roth sub-election)", () => {
  it("draws basis proportionally to the basis/balance ratio", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 30000,
        conversionBasis: 0,
        latestConversionYear: null,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    // 30k basis / 100k balance = 30% basis ratio.
    const draw = drawFromBasis({
      state,
      orderingRule: "pro_rata",
      balanceBeforeWithdrawal: 100000,
      withdrawal: 10000,
    });
    expect(draw.contributionDrawn).toBeCloseTo(3000, 0);
    expect(draw.growthDrawn).toBeCloseTo(7000, 0);
    expect(
      draw.contributionDrawn + draw.conversionDrawn + draw.growthDrawn,
    ).toBeCloseTo(10000, 0);
  });

  it("full-distribution equivalence: matches computeEmployerPlanRothAccess's Basis slice", () => {
    const contributionBasis = 15000;
    const conversionBasis = 5000;
    const balance = 80000;
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis,
        conversionBasis,
        latestConversionYear: 2021,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    const draw = drawFromBasis({
      state,
      orderingRule: "pro_rata",
      balanceBeforeWithdrawal: balance,
      withdrawal: balance, // full distribution
    });
    const slices = computeEmployerPlanRothAccess(
      balance,
      40, // currentAge, irrelevant to the basis/growth split itself
      false, // ruleOf55Eligible, irrelevant to the basis/growth split
      contributionBasis + conversionBasis,
    );
    const basisSlice = slices.find((s) => s.label.startsWith("Basis"))!;
    expect(draw.contributionDrawn + draw.conversionDrawn).toBeCloseTo(
      basisSlice.amount,
      2,
    );
  });

  // Notice 2010-84 Q&A-13: the basis a draw recovers is contribution basis
  // first, then conversions oldest first.
  it("the basis a draw recovers is contribution basis first, then the oldest conversion", () => {
    const state: RothBasisState = {
      contributionBasis: 10000,
      conversionLayers: [
        { year: 2022, amount: 10000 },
        { year: 2024, amount: 10000 },
      ],
      sourceYear: 2026,
      isSeeded: false,
      stale: false,
    };
    // 30,000 basis / 100,000 balance: 50,000 drawn recovers 15,000.
    const draw = drawFromBasis({
      state,
      orderingRule: "pro_rata",
      balanceBeforeWithdrawal: 100000,
      withdrawal: 50000,
    });
    expect(draw).toEqual({
      contributionDrawn: 10000,
      conversionDrawn: 5000,
      growthDrawn: 35000,
    });
    expect(applyBasisDraw(state, draw).conversionLayers).toEqual([
      { year: 2022, amount: 5000 },
      { year: 2024, amount: 10000 },
    ]);
  });

  it("zero balance before withdrawal never divides by zero", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 5000,
        conversionBasis: 0,
        latestConversionYear: null,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    const draw = drawFromBasis({
      state,
      orderingRule: "pro_rata",
      balanceBeforeWithdrawal: 0,
      withdrawal: 0,
    });
    expect(draw).toEqual({
      contributionDrawn: 0,
      conversionDrawn: 0,
      growthDrawn: 0,
    });
  });
});

describe("applyBasisDraw", () => {
  it("decrements basis by the drawn amounts, never below zero", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 10000,
        conversionBasis: 5000,
        latestConversionYear: 2022,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    const next = applyBasisDraw(state, {
      contributionDrawn: 4000,
      conversionDrawn: 5000,
      growthDrawn: 1000,
    });
    expect(next.contributionBasis).toBe(6000);
    expect(conversionBasisOf(next)).toBe(0);
    // Original state untouched.
    expect(state.contributionBasis).toBe(10000);
  });
});

describe("clampBasisToBalance", () => {
  it("is a no-op when basis is already within the balance", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 5000,
        conversionBasis: 0,
        latestConversionYear: null,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    expect(clampBasisToBalance(state, 10000)).toEqual(state);
  });

  it("clamps contribution basis before conversion basis when balance shrinks below total basis (mirrors early-access.ts's clamp order)", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 8000,
        conversionBasis: 4000,
        latestConversionYear: 2022,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    // Balance shrinks to 6000 — less than total basis (12000).
    const clamped = clampBasisToBalance(state, 6000);
    expect(clamped.contributionBasis).toBe(6000);
    expect(conversionBasisOf(clamped)).toBe(0);
  });

  it("zeroes both fields when balance is zero (dust-cleaned account)", () => {
    const state = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 3000,
        conversionBasis: 1000,
        latestConversionYear: 2020,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    const clamped = clampBasisToBalance(state, 0);
    expect(clamped.contributionBasis).toBe(0);
    expect(conversionBasisOf(clamped)).toBe(0);
  });
});

describe("conversion layers", () => {
  /** A 2022 and a 2025 conversion of 10,000 each, no contributions. */
  const ladder: RothBasisState = {
    contributionBasis: 0,
    conversionLayers: [
      { year: 2022, amount: 10000 },
      { year: 2025, amount: 10000 },
    ],
    sourceYear: 2026,
    isSeeded: false,
    stale: false,
  };

  it("stored basis reads as one layer at its latest conversion year", () => {
    const stored = {
      year: 2026,
      contributionBasis: 0,
      conversionBasis: 4000,
      latestConversionYear: 2023,
      isSeeded: false,
      updatedAt: new Date(),
    };
    expect(initRothBasisState(stored, 2026).conversionLayers).toEqual([
      { year: 2023, amount: 4000 },
    ]);
    expect(conversionLayersOf(stored)).toEqual([{ year: 2023, amount: 4000 }]);
    expect(initRothBasisState(null, 2026).conversionLayers).toEqual([]);
  });

  // The stored row's parser takes a negative total; it reads as it is
  // stored, a layer the slices skip, and a draw or cap takes it to 0.
  it("a negative stored total stays one layer, summed as it is", () => {
    const negative = initRothBasisState(
      {
        year: 2026,
        contributionBasis: 1000,
        conversionBasis: -50,
        latestConversionYear: 2024,
        isSeeded: false,
        updatedAt: new Date(),
      },
      2026,
    );
    expect(negative.conversionLayers).toEqual([{ year: 2024, amount: -50 }]);
    expect(conversionBasisOf(negative)).toBe(-50);
    const draw = drawFromBasis({
      state: negative,
      orderingRule: "basis_first",
      balanceBeforeWithdrawal: 2000,
      withdrawal: 500,
    });
    expect(draw.conversionDrawn).toBe(-50);
    expect(applyBasisDraw(negative, draw).conversionLayers).toEqual([]);
    expect(clampBasisToBalance(negative, 2000)).toBe(negative);
    expect(clampBasisToBalance(negative, 500).conversionLayers).toEqual([]);
  });

  it("a draw takes the oldest conversion first (Reg. 1.408A-6 A-8)", () => {
    const next = applyBasisDraw(ladder, {
      contributionDrawn: 0,
      conversionDrawn: 15000,
      growthDrawn: 0,
    });
    expect(conversionBasisOf(next)).toBe(5000);
    expect(next.conversionLayers).toEqual([{ year: 2025, amount: 5000 }]);
  });

  it("a cap below the basis keeps the oldest conversions, as computeRothIraAccess does", () => {
    const clamped = clampBasisToBalance(ladder, 12000);
    expect(conversionBasisOf(clamped)).toBe(12000);
    expect(clamped.conversionLayers).toEqual([
      { year: 2022, amount: 10000 },
      { year: 2025, amount: 2000 },
    ]);
  });

  it("the layers' total is rounded to cents", () => {
    expect(
      conversionBasisOf({
        conversionLayers: [
          { year: 2022, amount: 0.1 },
          { year: 2023, amount: 0.2 },
        ],
      }),
    ).toBe(0.3);
  });

  // No year on record: dated at its row's year, the latest it can be, so its
  // clock runs no earlier than the real one.
  it("a stored total with no conversion year is dated at its row's year", () => {
    expect(
      conversionLayersOf({
        year: 2025,
        conversionBasis: 4000,
        latestConversionYear: null,
      }),
    ).toEqual([{ year: 2025, amount: 4000 }]);
  });
});

describe("recapturedConversions", () => {
  const basis = {
    contributionBasis: 1000,
    layers: [
      { year: 2018, amount: 2000, seasoned: true },
      { year: 2024, amount: 500, seasoned: false },
    ],
  };

  it("nothing while the basis portion stays within contributions", () => {
    expect(recapturedConversions(800, basis)).toBe(0);
  });

  it("past contributions, the oldest conversion comes out first", () => {
    expect(recapturedConversions(2500, basis)).toBe(0);
    expect(recapturedConversions(3200, basis)).toBe(200);
  });

  it("at most the conversions in their clocks", () => {
    expect(recapturedConversions(9000, basis)).toBe(500);
  });

  it("conversionsInClockTaken names each in-clock conversion taken, oldest first", () => {
    const two = {
      contributionBasis: 1000,
      layers: [...basis.layers, { year: 2025, amount: 700, seasoned: false }],
    };
    expect(conversionsInClockTaken(3000, two)).toEqual([]);
    expect(conversionsInClockTaken(3700.004, two)).toEqual([
      { year: 2024, taken: 500 },
      { year: 2025, taken: 200 },
    ]);
  });
});

describe("addConversionBasis", () => {
  const empty = initRothBasisState(null, 2026);

  it("adds a conversion as its own layer, oldest first", () => {
    const state = addConversionBasis(
      addConversionBasis(empty, 2026, 1000),
      2027,
      500,
    );
    expect(state.conversionLayers).toEqual([
      { year: 2026, amount: 1000 },
      { year: 2027, amount: 500 },
    ]);
    expect(conversionBasisOf(state)).toBe(1500);
  });

  it("two conversions in one year make one layer", () => {
    const state = addConversionBasis(
      addConversionBasis(empty, 2026, 1000.1),
      2026,
      0.2,
    );
    expect(state.conversionLayers).toEqual([{ year: 2026, amount: 1000.3 }]);
  });

  it("a stored total stays the oldest layer, ahead of projected ones", () => {
    const stored = initRothBasisState(
      {
        year: 2025,
        contributionBasis: 0,
        conversionBasis: 2000,
        latestConversionYear: 2024,
        isSeeded: false,
        updatedAt: new Date("2025-01-01"),
      },
      2026,
    );
    expect(addConversionBasis(stored, 2026, 300).conversionLayers).toEqual([
      { year: 2024, amount: 2000 },
      { year: 2026, amount: 300 },
    ]);
  });

  it("a draw takes the oldest conversion first; the clamp keeps the oldest", () => {
    const state = addConversionBasis(
      addConversionBasis(empty, 2026, 1000),
      2027,
      1000,
    );
    const draw = drawFromBasis({
      state,
      orderingRule: "basis_first",
      balanceBeforeWithdrawal: 2500,
      withdrawal: 1200,
    });
    expect(applyBasisDraw(state, draw).conversionLayers).toEqual([
      { year: 2027, amount: 800 },
    ]);
    expect(clampBasisToBalance(state, 1500).conversionLayers).toEqual([
      { year: 2026, amount: 1000 },
      { year: 2027, amount: 500 },
    ]);
  });

  it("nothing for a conversion of $0", () => {
    expect(addConversionBasis(empty, 2026, 0)).toEqual(empty);
  });

  it("never changes the state it is given", () => {
    const before = addConversionBasis(empty, 2026, 1000);
    addConversionBasis(before, 2026, 500);
    expect(before.conversionLayers).toEqual([{ year: 2026, amount: 1000 }]);
  });
});
