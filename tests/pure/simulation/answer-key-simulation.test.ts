/**
 * Answer key, Simulation: the sampler's parts, percentiles, the plan judge,
 * today's dollars, the shipped presets and "vs budget"
 * (`.scratch/docs/drafts/answer-key.md` § Simulation; rulings in
 * `reviews/2026-11-01/rebuild/simulation-verdicts.md` § "Cases ready to
 * become answer-key tests", worked rules in `reviews/2026-11-01/specs/
 * simulation.md`, cited by SP id). Ids are the verdict's own, prefixed
 * `sim/`; the bracketed part is the docs/CALCULATIONS.md row.
 *
 * Every figure is worked by hand from the rule, never read from `src/`.
 * The slow statistical and replay cases (K2, K12, K13a, K13b, K14, K15)
 * run in the benchmark project:
 * `tests/benchmarks/answer-key-simulation-reference.test.ts`.
 *
 * Not written as figures: K7 and K9 are blocked (the `it.todo`s at the
 * end name what unblocks them).
 */
import { describe, expect, it } from "vitest";
import { xfail } from "../../fixtures/answer-key";
import {
  ALL_IN_ONE,
  NO_CLAMP,
  STOCKS,
  BONDS,
  STOCK_BOND_CORRELATION,
  MIX_60_40,
  p2,
  retiree,
  type Retiree,
} from "../../fixtures/answer-key-simulation";
import {
  blendedReturnStats,
  buildCorrelationMatrix,
  choleskyDecomposition,
  portfolioMedianRate,
  createPRNG,
  interpolateAllocations,
} from "@/lib/pure/simulation/random";
import { glidePathFromRows } from "@/lib/pure/simulation/stock-share";
import { calculateMonteCarlo } from "@/lib/pure/simulation/monte-carlo";
import { percentile } from "@/lib/pure/simulation/trial-summary";
import { calculateProjection } from "@/lib/pure/engine";
import { assessPlan } from "@/lib/pure/retirement/plan-outcome";
import { buildRiskNarrative } from "@/lib/pure/advice/report/risk-narrative";
import { readSimulationPresetsFile } from "@/lib/db/migrate/reference-data";
import type { MonteCarloInput } from "@/lib/pure/simulation/monte-carlo.types";

/** `A × Bᵀ` for square matrices. */
function timesTranspose(a: number[][], b: number[][]): number[][] {
  return a.map((row) =>
    b.map((other) => row.reduce((s, x, k) => s + x * other[k]!, 0)),
  );
}

/** A Simulation that can't vary: one class at a fixed return, no
 *  volatility, no inflation spread, so every trial is the same path and
 *  the figures can be worked by hand. */
function flatSimulation(h: Retiree, rate: number): MonteCarloInput {
  return {
    engineInput: retiree(h),
    numTrials: 5,
    seed: 1,
    assetClasses: [{ id: 1, name: "One", meanReturn: rate, stdDev: 0 }],
    correlations: [],
    glidePath: ALL_IN_ONE,
    ...NO_CLAMP,
  };
}

const DEFLATE_BY_DATE =
  'v0.11 Simulation "Decided: deflate each balance by its own date" (decision F3, with D2)';
const PRESET_OVERRIDE =
  'v0.11 Simulation "Conservative has no International Bonds override"';
const SUCCESS_ITEM = `v0.11 Simulation ""Success" isn't comparable across strategies and is misdescribed" (decision "'vs budget' compares delivered spending")`;

// ---------------------------------------------------------------------------
// The sampler's parts (random.ts)
// ---------------------------------------------------------------------------

describe("answer key: seeded draws, Cholesky and blend moments", () => {
  it("sim/K1 [SIM-01] Mulberry32 matches the published reference outputs", () => {
    // SP-61: bryc's Mulberry32 ("PRNGs" page, the reference code Ledgr
    // copies), first three outputs from seeds 1 and 12345, exact (the
    // algorithm is integer arithmetic ÷ 2^32, so there's nothing to round).
    const first3 = (seed: number) => {
      const g = createPRNG(seed);
      return [g(), g(), g()];
    };
    expect(first3(1)).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522,
    ]);
    expect(first3(12345)).toEqual([
      0.9797282677609473, 0.3067522644996643, 0.484205421525985,
    ]);
  });

  it("sim/K3 [SIM-03] a positive-definite matrix factors back to itself", () => {
    // SP-53, SP-55: L lower-triangular with L·Lᵀ = A. By hand: L00 = 1,
    // L10 = .8, L11 = √(1 − .64) = .6, L20 = .3, L21 = (−.3 − .24)/.6 =
    // −.9, L22 = √(1 − .09 − .81) = √.1. Checked through L·Lᵀ within 1e-12,
    // so the test doesn't depend on the factor's own rounding.
    const a = [
      [1, 0.8, 0.3],
      [0.8, 1, -0.3],
      [0.3, -0.3, 1],
    ];
    const l = choleskyDecomposition(a);
    expect(l[1]![1]).toBeCloseTo(0.6, 12);
    expect(l[2]![1]).toBeCloseTo(-0.9, 12);
    expect(l[2]![2]).toBeCloseTo(Math.sqrt(0.1), 12);
    const back = timesTranspose(l, l);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        expect(Math.abs(back[i]![j]! - a[i]![j]!)).toBeLessThanOrEqual(1e-12);
  });

  // K4: SP-53/54. By hand on [[1,.9,.9],[.9,1,−.9],[.9,−.9,1]]: L00 = 1,
  // L10 = .9, L11 = √.19, L20 = .9, L21 = (−.9 − .81)/√.19 = −3.92301,
  // pivot 1 − .81 − 15.39 = −15.2 < 0: not positive semidefinite (smallest
  // eigenvalue −0.8, spec Appendix B), so the factor doesn't exist. Clamping
  // the pivot to 0 would give row 3 of L·Lᵀ = .81 + 1.71²/.19 = 16.2
  // instead of 1: class 3 drawn with 16.2 times its variance.
  const NOT_PSD = [
    [1, 0.9, 0.9],
    [0.9, 1, -0.9],
    [0.9, -0.9, 1],
  ];
  it("sim/K4 [SIM-03] a matrix that isn't positive semidefinite is refused", () => {
    expect(() => choleskyDecomposition(NOT_PSD)).toThrow(/semi-?definite|PSD/i);
  });

  it("sim/K5 [SIM-04] 60/40 blend: mean 8.00%, volatility 11.292%", () => {
    // SP-10: R_p = Σ wᵢRᵢ, so E[r_p] = .6 × .10 + .4 × .05 = .0800 and
    // Var = wᵀCw on the simple returns. Each class is log-normal (SP-4):
    // σ²ᵢ = ln(1 + sᵢ²/(1+aᵢ)²) = .0264246 (stocks), .0044346 (bonds).
    // With normal-space correlation ρ = .05037 (simple-return .05, § 8),
    // Cov = (1.10)(1.05)(exp(ρ σ₁σ₂) − 1) = 1.155 × (exp(.05037 ×
    // .0108252) − 1) = .00062995. Var = .36 × .0324 + .16 × .0049 + 2 ×
    // .24 × .00062995 = .0127504; volatility √.0127504 = .112918 (spec:
    // 11.292%).
    const classes = [STOCKS, BONDS];
    const stats = blendedReturnStats(
      classes,
      buildCorrelationMatrix(classes, [
        { classAId: 1, classBId: 2, correlation: STOCK_BOND_CORRELATION },
      ]),
      MIX_60_40,
      65,
    );
    expect(stats).not.toBeNull();
    expect(Math.abs(stats!.expectedReturn - 0.08)).toBeLessThanOrEqual(1e-12);
    expect(Math.abs(stats!.volatility - 0.11292)).toBeLessThanOrEqual(5e-6);
  });

  it("sim/K6 [SIM-18] 60/40 median rate: 7.4145%, not Σ w·G's 7.041%", () => {
    // Decision F2: the fixed-return line compounds at the mix's median rate.
    // K5's moments, mean .08 and variance .0127504, read as a log-normal:
    // s² = ln(1 + .0127504 / 1.08²) = .0108721; m = ln 1.08 − s²/2 =
    // .0769610 − .0054360 = .0715250; e^m − 1 = .074145. The skeptic's 4M
    // draws give exp(E ln(1 + R_p)) − 1 = 7.408% ± .005% (D5); this closed
    // form is within .01 point. Σ w·G = .6 × 8.5562% + .4 × 4.7674% = 7.041%.
    const classes = [STOCKS, BONDS];
    const rate = portfolioMedianRate(
      classes,
      buildCorrelationMatrix(classes, [
        { classAId: 1, classBId: 2, correlation: STOCK_BOND_CORRELATION },
      ]),
      { 1: 0.6, 2: 0.4 },
    );
    expect(Math.abs(rate - 0.074145)).toBeLessThanOrEqual(5e-6);
    expect(Math.abs(rate - 0.07408)).toBeLessThanOrEqual(1e-4);
  });
});

// ---------------------------------------------------------------------------
// Percentiles (Hyndman & Fan type 7)
// ---------------------------------------------------------------------------

describe("answer key: percentile bands", () => {
  it("sim/K8 [SIM-12] type 7 percentiles on hand rows", () => {
    // SP-29, R's default (Hyndman & Fan 1996, type 7): h = (n − 1)p, then
    // x[⌊h⌋] + (h − ⌊h⌋)(x[⌊h⌋+1] − x[⌊h⌋]), zero-based.
    // 100, 200, 300, 400, 1000: p10 h = .4 → 100 + .4 × 100 = 140;
    // p90 h = 3.6 → 400 + .6 × 600 = 760.
    // 10, 20, 30, 40: p25 h = .75 → 10 + .75 × 10 = 17.5;
    // p75 h = 2.25 → 30 + .25 × 10 = 32.5.
    const five = [100, 200, 300, 400, 1000];
    const four = [10, 20, 30, 40];
    expect(percentile(five, 10)).toBeCloseTo(140, 9);
    expect(percentile(five, 90)).toBeCloseTo(760, 9);
    expect(percentile(four, 25)).toBeCloseTo(17.5, 9);
    expect(percentile(four, 75)).toBeCloseTo(32.5, 9);
  });
});

// ---------------------------------------------------------------------------
// The plan judge (plan-outcome.ts) and today's dollars
// ---------------------------------------------------------------------------

describe("answer key: the plan judge and today's dollars", () => {
  it("sim/K10 [SIM-10] the money runs out exactly, $1 short, $5,000 short", () => {
    // SP-46, SP-40, D4. 0% return and 0% inflation: 30 start-of-year
    // withdrawals of 40,000 need exactly 30 × 40,000 = 1,200,000.
    // - 1,200,000: the last withdrawal leaves exactly $0 and no later year
    //   needs money (SP-46): success.
    // - 1,199,999: year 30 is $1 short; the materiality floor is
    //   max($50, 1% × 40,000) = $400 (decumulation-year.ts, DESIGN § the
    //   plan judge; decision F7 keeps it), so $1 isn't material: success.
    // - 1,195,000: 1,195,000 − 29 × 40,000 = 35,000 left for year 30
    //   (2055, age 94), $5,000 short ≥ $400 with the money gone: fails,
    //   `depleted`.
    // The run's 30 rows end in its end year, 2055.
    const judge = (start: number) => {
      const r = calculateProjection(
        retiree({ start, spend: 40_000, years: 30, inflation: 0 }),
      );
      expect(r.projectionByYear).toHaveLength(30);
      return assessPlan(r);
    };
    expect(judge(1_200_000).succeeded).toBe(true);
    expect(judge(1_199_999).succeeded).toBe(true);
    const short = judge(1_195_000);
    expect(short.succeeded).toBe(false);
    expect(short.failureReason).toBe("depleted");
    expect(short.failureYear).toBe(2055);
  });

  describe("sim/K11 [SIM-13] today's dollars at the end of the row", () => {
    // SP-27, D3. Retired, Roth 1,000,000, spending 40,000 drawn at the
    // start of the year, 5% return, 3% inflation, no spread, as of
    // January 1 2026. 2026 row: (1,000,000 − 40,000) × 1.05 = 1,008,000
    // nominal, a balance measured on December 31, one year from the as-of
    // date. In today's dollars by its own date (decision F3):
    // 1,008,000 / 1.03 = 978,640.78. Today Ledgr divides by the row's
    // start-of-year index (1.03⁰ = 1) and shows 1,008,000 (key's Today on
    // 24bae33b). As of January 1 year 0 is a whole year either way (D2
    // decides other as-of dates).
    xfail({
      id: "sim/K11 [SIM-13]",
      todo: DEFLATE_BY_DATE,
      run: () => {
        const r = calculateMonteCarlo(
          flatSimulation(
            { start: 1_000_000, spend: 40_000, years: 30, inflation: 0.03 },
            0.05,
          ),
        );
        return {
          nominal: r.percentileBands[0]!.p50,
          today: r.today.percentileBands[0]!.p50,
        };
      },
      expected: { nominal: 1_008_000, today: 978_640.78 },
      today: { nominal: 1_008_000, today: 1_008_000 },
    });
  });
});

// ---------------------------------------------------------------------------
// "vs budget" (spending-terms trace #13)
// ---------------------------------------------------------------------------

describe('answer key: "vs budget" compares delivered spending', () => {
  describe("sim/T5 [SIM-11] Fixed strategy, the money runs out in year 3", () => {
    // Trace #9/#13; decision "'vs budget' compares delivered spending, not
    // the strategy's target" (DECISIONS § Spending terms trace). Invented
    // household: Fixed strategy, Roth 100,000, Retirement budget 40,000 a
    // year, 0% return, no volatility, 0% inflation, 30 years. Every trial is
    // the same path. Start-of-year withdrawals:
    //   year 1 delivers 40,000 (60,000 left), year 2 40,000 (20,000 left),
    //   year 3 20,000 (all that's left), years 4-30 deliver 0.
    // The budget line stays 40,000 (0% inflation). "vs budget" counts a
    // trial stable when delivered spending is at least 75% of the budget
    // every retirement year (SIMULATION_SPENDING_STABILITY_THRESHOLD, Ledgr's
    // choice): year 3 is 20,000 / 40,000 = 50% and year 4 is 0%, so no
    // trial is stable: "vs budget" 0 of 5 = 0%, with year 3's ratio 0.5 and
    // year 4's 0. Today `strategySpending` returns Fixed's target
    // (`projectedExpenses`, 40,000 every year: `strategy-spending.ts:12-18`,
    // read at `monte-carlo.ts:483-486`), so every trial reads stable: 100%,
    // ratios 1.
    xfail({
      id: "sim/T5 [SIM-11]",
      todo: SUCCESS_ITEM,
      run: () => {
        const r = calculateMonteCarlo(
          flatSimulation(
            { start: 100_000, spend: 40_000, years: 30, inflation: 0 },
            0,
          ),
        );
        const bands = r.spendingStabilityBands?.budgetRatio;
        return {
          vsBudget: r.budgetStabilityRate,
          year3: bands?.[2]?.p50 ?? Number.NaN,
          year4: bands?.[3]?.p50 ?? Number.NaN,
        };
      },
      expected: { vsBudget: 0, year3: 0.5, year4: 0 },
      today: { vsBudget: 1, year3: 1, year4: 1 },
    });

    // The stability bands are labelled by the years they read: the
    // retirement years that spend, from the first one. Retired in 2020, the
    // plan starts in 2026 at 65, so the first band is 2026 at 65 (not the
    // retirement year, 2020 at 59), and there are 30 of them, one a year.
    it("sim/T5-labels [SIM-11] a household retired before the plan starts: the first stability band is 2026 at 65, 30 bands", () => {
      const sim = flatSimulation(
        { start: 2_000_000, spend: 40_000, years: 30, inflation: 0 },
        0,
      );
      const r = calculateMonteCarlo({
        ...sim,
        engineInput: { ...sim.engineInput, retirementYear: 2020 },
      });
      const bands = r.spendingStabilityBands?.stratRatio ?? [];
      expect({
        year: bands[0]?.year,
        age: bands[0]?.age,
        count: bands.length,
      }).toEqual({ year: 2026, age: 65, count: 30 });
    });
  });

  describe("sim/SS [SIM-11] Social Security outgrows the budget: no year is cut", () => {
    // Invented retiree, 65 in 2026: Fixed strategy, Roth 1,000,000,
    // Retirement budget 40,000, 0% return, no volatility, inflation 3%
    // before retirement and 2% after, Social Security 39,000 a year from
    // 65 (today's dollars, grown at the general 3%). Single: provisional
    // income is half the benefit, 19,500 in 2026, under 25,000 (IRC
    // 86(c)(1)), and Roth draws aren't income, so the year's tax is 0.
    // Draws (budget − SS, each the year's target):
    //   2026: 40,000 − 39,000 = 1,000
    //   2027: 40,000 × 1.02 − 39,000 × 1.03 = 40,800 − 40,170 = 630
    //   2028: 41,616 − 41,375.10 = 240.90
    //   2029: 42,448.32 − 42,616.35 < 0, so the target and the draw are 0
    // and Social Security stays above the budget (1.03 > 1.02). The
    // balance stays near 998,000: nothing runs out and no year draws less
    // than its target, so every trial is stable: "vs strategy" 100%.
    it("sim/SS [SIM-11] every trial is stable and succeeds", () => {
      const h = {
        start: 1_000_000,
        spend: 40_000,
        years: 30,
        inflation: 0.03,
      };
      const r = calculateMonteCarlo({
        ...flatSimulation(h, 0),
        engineInput: {
          ...retiree(h),
          postRetirementRaise: 0.02,
          socialSecurityEntries: [
            {
              personId: 1,
              personName: "Ann",
              birthYear: 1961,
              startAge: 65,
              annualAmount: 39_000,
            },
          ],
        },
      });
      expect({
        success: r.successRate,
        vsStrategy: r.spendingStabilityRate,
      }).toEqual({ success: 1, vsStrategy: 1 });
    });
  });

  // Invented household: Fixed strategy, Roth 2,000,000, Retirement budget
  // 40,000, 0% return and inflation, 10 years from 65. Social Security of
  // 50,000 starts at 70 and covers the budget, so from 70 the strategy asks
  // nothing of the portfolio: its baseline (`targetWithdrawal`) is 0 and it
  // draws 0. Years 65-69 draw 40,000 of a 40,000 baseline: ratio 1. Years
  // 70-74 asked nothing and got it, with no unmet need: ratio 1, no breach.
  // So 10 bands, every median 1, 0 breached years, and every trial is
  // stable: "vs strategy" 5 of 5 = 100%.
  it("sim/T6 [SIM-11] a year with no strategy baseline and no unmet need reads 100% and breaches nothing", () => {
    const sim = flatSimulation(
      { start: 2_000_000, spend: 40_000, years: 10, inflation: 0 },
      0,
    );
    const r = calculateMonteCarlo({
      ...sim,
      engineInput: {
        ...sim.engineInput,
        socialSecurityEntries: (
          sim.engineInput.socialSecurityEntries ?? []
        ).map((e) => ({ ...e, annualAmount: 50_000 })),
      },
    });
    const bands = r.spendingStabilityBands?.stratRatio ?? [];
    expect({
      bands: bands.map((b) => b.age),
      breachedYears: bands.filter((b) => (b.breachRate ?? 0) > 0).length,
      p50: bands.map((b) => b.p50),
      vsStrategy: r.spendingStabilityRate,
    }).toEqual({
      bands: [65, 66, 67, 68, 69, 70, 71, 72, 73, 74],
      breachedYears: 0,
      p50: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      vsStrategy: 1,
    });
  });

  // Invented household: Fixed strategy, Roth 100,000, Retirement budget
  // 40,000, 0% return and inflation, 6 years from 65, Social Security of
  // 50,000 from 65. The budget is 10,000 a month (120,000 a year) from 2028.
  // 2026-27: Social Security covers the budget, so the strategy draws 0 of a
  // 0 baseline (ratio 1), and the 10,000 left over each year is saved
  // (120,000 by 2028). 2028 draws 70,000 of 70,000 (ratio 1), 2029 the last
  // 50,000 of a 70,000 need: 20,000 goes unmet, so it reads 0 (sim/T9). 2030
  // asks 70,000, the money is gone and the need goes unmet: ratio 0. So
  // every trial breaches 75% from 2029: "vs strategy" 0 of 5 = 0%. A year 1
  // that draws nothing doesn't make the trial stable.
  it("sim/T7 [SIM-11] a first year Social Security covers doesn't make a trial stable when a later year's need goes unmet", () => {
    const sim = flatSimulation(
      { start: 100_000, spend: 40_000, years: 6, inflation: 0 },
      0,
    );
    const r = calculateMonteCarlo({
      ...sim,
      engineInput: {
        ...sim.engineInput,
        socialSecurityEntries: (
          sim.engineInput.socialSecurityEntries ?? []
        ).map((e) => ({ ...e, startAge: 65, annualAmount: 50_000 })),
        budgetOverrides: [{ year: 2028, value: 10_000 }],
      },
    });
    const bands = r.spendingStabilityBands?.stratRatio ?? [];
    expect({
      p50: bands.map((b) => b.p50),
      vsStrategy: r.spendingStabilityRate,
    }).toEqual({
      p50: [1, 1, 1, 0, 0, 0],
      vsStrategy: 0,
    });
  });

  // Invented household: Constant Percentage, 5% with a 90% floor, Social
  // Security inside the amount. Roth 1,000,000, 3 years from 65, 0%
  // inflation, Social Security 50,000 from 65 (provisional income 25,000,
  // so the tax is 0). One class a year: +100% at 65, -40% at 66, 0% at 67.
  //   2026: amount 5% × 1,000,000 = 50,000; Social Security pays it all,
  //         draw 0; 1,000,000 × 2 = 2,000,000.
  //   2027: amount 100,000, draw 50,000; 1,950,000 × 0.6 = 1,170,000.
  //   2028: amount 58,500 (floor 45,000), draw 8,500.
  // The strategy has no raise, so a year is measured against the first year
  // that draws (2027: 50,000), kept up with inflation. 2026 drew nothing and
  // asked nothing: ratio 1. 2027: 1. 2028: 8,500 / 50,000 = 0.17, under 75%:
  // "vs strategy" 0 of 5 = 0%.
  it("sim/T8 [SIM-11] a strategy without raises is measured from its first year that draws, not a year Social Security covers", () => {
    const sim = flatSimulation(
      { start: 1_000_000, spend: 40_000, years: 3, inflation: 0 },
      0,
    );
    const r = calculateMonteCarlo({
      ...sim,
      assetClasses: [
        { id: 1, name: "Up", meanReturn: 1, stdDev: 0 },
        { id: 2, name: "Down", meanReturn: -0.4, stdDev: 0 },
        { id: 3, name: "Flat", meanReturn: 0, stdDev: 0 },
      ],
      glidePath: [
        { age: 65, allocations: { 1: 1 } },
        { age: 66, allocations: { 2: 1 } },
        { age: 67, allocations: { 3: 1 } },
      ],
      engineInput: {
        ...sim.engineInput,
        socialSecurityEntries: (
          sim.engineInput.socialSecurityEntries ?? []
        ).map((e) => ({ ...e, startAge: 65, annualAmount: 50_000 })),
        decumulationDefaults: {
          ...sim.engineInput.decumulationDefaults,
          withdrawalStrategy: "constant_percentage",
          strategyParams: {
            constant_percentage: {
              withdrawalPercent: 0.05,
              floorPercent: 0.9,
              ssInAmount: true,
            },
          },
        },
      },
    });
    const bands = r.spendingStabilityBands?.stratRatio ?? [];
    expect({
      p50: bands.map((b) => Math.round(b.p50 * 1e4) / 1e4),
      success: r.successRate,
      vsStrategy: r.spendingStabilityRate,
    }).toEqual({
      p50: [1, 1, 0.17],
      success: 1,
      vsStrategy: 0,
    });
  });

  // Invented household: Fixed strategy (it raises), Roth 100,000, Retirement
  // budget 40,000, 0% return and inflation, 3 years from 65. Start-of-year
  // draws: 2026 40,000 (60,000 left), 2027 40,000 (20,000 left), 2028 the
  // last 20,000. 2028's need is 40,000, so 20,000 goes unmet (over the
  // floor) and the plan judge fails every trial: success 0. Its target is
  // capped at the balance, so its draw (20,000) is all of its baseline
  // (20,000): read as a ratio, 1. A year whose need went materially unmet
  // reads 0 whatever its baseline: medians [1, 1, 0] and "vs strategy" 0 of
  // 5 = 0%, agreeing with the plan judge.
  it("sim/T9 [SIM-11] a year whose need goes unmet reads 0 even when its capped target was met", () => {
    const r = calculateMonteCarlo(
      flatSimulation(
        { start: 100_000, spend: 40_000, years: 3, inflation: 0 },
        0,
      ),
    );
    const bands = r.spendingStabilityBands?.stratRatio ?? [];
    expect({
      p50: bands.map((b) => b.p50),
      success: r.successRate,
      vsStrategy: r.spendingStabilityRate,
    }).toEqual({
      p50: [1, 1, 0],
      success: 0,
      vsStrategy: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// The shipped presets (reference-data/simulation-presets.json)
// ---------------------------------------------------------------------------

describe("answer key: the shipped presets", () => {
  // K16: under a preset whose return multiplier is 0 (Conservative), a
  // class with no return override is drawn at its table mean × 0.5
  // (`presetAssetClasses`, `simulation-preset.ts:139`, the documented
  // fallback at :117-118). v0.9.9's typed "not configured" states cover a
  // missing preset, asset classes or glide path, not a missing override,
  // so nothing tells the household. The verdict's guard: every active
  // class has an override under such a preset. In the shipped file (v0.9.9) Conservative overrides five of the six active
  // classes; International Bonds (table 4.5%) has none, so it would draw
  // at 4.5% × 0.5 = 2.25%, under Conservative's own US Bonds 3.5%. No
  // glide path weights it today (a data trap).
  const presets = readSimulationPresetsFile();
  const active = presets.asset_class_params
    .filter((c) => c.is_active)
    .map((c) => c.name);
  const missingOverrides = (key: string) => {
    const has = new Set(
      presets.mc_preset_return_overrides
        .filter((o) => o.preset === key)
        .map((o) => o.asset_class),
    );
    return active.filter((name) => !has.has(name));
  };
  const zeroMultiplier = presets.mc_presets
    .filter((p) => p.is_active && Number(p.return_multiplier) === 0)
    .map((p) => p.key);

  it.fails(
    'sim/K16 [SIM-16] — expected failure until v0.11 Simulation "Conservative has no International Bonds override"',
    () => {
      expect(zeroMultiplier.length).toBeGreaterThan(0);
      for (const key of zeroMultiplier)
        expect(missingOverrides(key)).toEqual([]);
    },
  );
  it(`sim/K16:today [SIM-16] — today's figure, wrong until ${PRESET_OVERRIDE}`, () => {
    expect(zeroMultiplier).toEqual(["conservative"]);
    expect(missingOverrides("conservative")).toEqual(["International Bonds"]);
  });

  describe("sim/SM5 [SIM-06] US Equities from one published series", () => {
    // Damodaran, "Historical Returns on Stocks, Bonds and Bills: 1928-2025"
    // (NYU Stern, histretSP), S&P 500 with dividends, nominal, 98 years:
    // arithmetic mean 11.8547%, sample (n − 1) standard deviation
    // 19.4034%, stored to 6 decimals as 0.118547 and 0.194034. The presets
    // scale the row (Conservative's deviation 0.194034 × 1.15 = 0.223139).
    // Today the row is 0.10 / 0.16, which fits no published window.
    xfail({
      id: "sim/SM5 [SIM-06]",
      todo: 'v0.11.3 Simulation "Re-source mean and volatility from one published series" (decision F1)',
      run: () => {
        const row = presets.asset_class_params.find(
          (c) => c.name === "US Equities",
        )!;
        return {
          mean: Number(row.mean_return),
          stdDev: Number(row.std_dev),
        };
      },
      expected: { mean: 0.118547, stdDev: 0.194034 },
      today: { mean: 0.1, stdDev: 0.16 },
      tolerance: 0.0000005,
    });
  });

  describe("sim/SM10 [SIM-16] Aggressive's stock share is never below Default's", () => {
    // Decision F6: at every glide-path age, Aggressive holds at least
    // Default's stock share (US plus International Equities). The figure
    // is the largest shortfall, 0 once it holds. Today, from the shipped
    // glide paths: 65: .60 − .58 = .02; 75: .55 − .43 = .12;
    // 85: .50 − .35 = .15, so the largest is .15.
    const STOCK_CLASSES = new Set(["US Equities", "International Equities"]);
    const stockShare = (preset: string) => {
      const byAge = new Map<number, number>();
      for (const g of presets.mc_preset_glide_paths)
        if (g.preset === preset && STOCK_CLASSES.has(g.asset_class))
          byAge.set(g.age, (byAge.get(g.age) ?? 0) + Number(g.allocation));
      return byAge;
    };
    xfail({
      id: "sim/SM10 [SIM-16]",
      todo: "v0.11.3 Simulation \"Aggressive's retirement stock share never below Default's\" (decision F6)",
      run: () => {
        const aggressive = stockShare("aggressive");
        const defaults = stockShare("default");
        expect([...aggressive.keys()]).toEqual([...defaults.keys()]);
        const shortfalls = [...defaults].map(
          ([age, share]) => share - aggressive.get(age)!,
        );
        return { largestShortfall: Math.max(0, ...shortfalls) };
      },
      expected: { largestShortfall: 0 },
      today: { largestShortfall: 0.15 },
      tolerance: 1e-9,
    });
    // Between two shipped ages the run reads the glide path by linear
    // interpolation of each class. Age 68 is 0.3 of the way from 65 to 75:
    // Default .60 + .3 × (.55 − .60) = .585, Aggressive .58 + .3 × (.43 −
    // .58) = .535, shortfall .05. Age 80 is halfway from 75 to 85: Default
    // .525, Aggressive .39, shortfall .135.
    const classIndex = new Map(
      presets.asset_class_params.map((c, i) => [c.name, i]),
    );
    const stockIds = [...STOCK_CLASSES].map((name) => classIndex.get(name)!);
    const interpolatedShare = (preset: string, age: number) => {
      const glidePath = glidePathFromRows(
        presets.mc_preset_glide_paths
          .filter((g) => g.preset === preset)
          .map((g) => ({
            age: g.age,
            assetClassId: classIndex.get(g.asset_class)!,
            allocation: g.allocation,
          })),
      );
      const at = interpolateAllocations(glidePath, age);
      return stockIds.reduce((sum, id) => sum + (at[id] ?? 0), 0);
    };
    const shortfallAt = (age: number) =>
      Math.max(
        0,
        interpolatedShare("default", age) -
          interpolatedShare("aggressive", age),
      );
    xfail({
      id: "sim/SM10:between [SIM-16]",
      todo: "v0.11.3 Simulation \"Aggressive's retirement stock share never below Default's\" (decision F6)",
      run: () => ({ at68: shortfallAt(68), at80: shortfallAt(80) }),
      expected: { at68: 0, at80: 0 },
      today: { at68: 0.05, at80: 0.135 },
      tolerance: 1e-9,
    });
  });
});

// ---------------------------------------------------------------------------
// The report's worst-case sentence (risk-narrative.ts)
// ---------------------------------------------------------------------------

describe("answer key: the worst 5% sentence", () => {
  // Decision: name a failure age only when 5% or more of trials fail, as a
  // whole age; otherwise the sentence gives the worst 5%'s end balance.
  // Seeded runs of the spec's P2 household (60/40, 3% inflation, 30
  // years, 200 trials, seed 7) at two budgets; each case checks the run's
  // failure share first, so only the rule decides the figure.
  const run = (spend: number) =>
    calculateMonteCarlo({
      ...p2(200, 7),
      engineInput: retiree({
        start: 1_000_000,
        spend,
        years: 30,
        inflation: 0.03,
      }),
    });
  const namedAge = (text: string) => {
    const m = /falls short by age (\d+(?:\.\d+)?)/.exec(text);
    return m ? Number(m[1]) : null;
  };

  describe("sim/F1 [SIM-21] under 5% of trials fail: no age is named", () => {
    // 30,000 a year: 3 of 200 trials (1.5%) run out, under 5%, so the
    // sentence names no age.
    it("sim/F1 [SIM-21] names no age", () => {
      const r = run(30_000);
      expect(r.successRate).toBe(0.985);
      expect(namedAge(buildRiskNarrative(r).worstCaseNarrative)).toBeNull();
    });
  });

  describe("sim/F1:whole [SIM-21] 5% or more fail: the age is whole", () => {
    // 39,000 a year: 14 of 200 trials (7%) run out, so an age is named:
    // 5% of 200 is 10 trials, so the 10th-earliest failure age, floored:
    // 91, not the 5th percentile of the 14 failures alone.
    it("sim/F1:whole [SIM-21] names a whole age", () => {
      const r = run(39_000);
      expect(r.successRate).toBe(0.93);
      const age = namedAge(buildRiskNarrative(r).worstCaseNarrative);
      expect(age).toBe(91);
    });
  });
});

// ---------------------------------------------------------------------------
// Not written yet
// ---------------------------------------------------------------------------

describe("answer key: Simulation cases waiting on an item", () => {
  // K7: displayed volatility on the Default preset at 65 (weights
  // .40/.20/.25/.09/.06) is 9.24% by the blendedReturnStats formula, not
  // the 11.47% Σ w·s shown; F1 re-sources those rows, so the figure goes
  // stale. K5 covers the formula on invented rows meanwhile.
  it.todo(
    'sim/K7: blocked on v0.11 Simulation "Decided: re-source mean and volatility from one published series" (decision F1)',
  );
  // K9 (SP-24): three trials, nominal 100 / 200 / 400 at index 4 / 1 / 2,
  // give real 25 / 200 / 200: median 200 (the forbidden median-then-
  // deflate gives 200 / 2 = 100). The percentile-of-real step isn't
  // reachable from a test.
  it.todo(
    'sim/K9: blocked on v0.11 Simulation "Simulation tests that can\'t fail for their rule" (a percentile-of-real seam)',
  );
});
