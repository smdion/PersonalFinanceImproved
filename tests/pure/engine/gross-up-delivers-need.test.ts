/**
 * The gross-up solves `W - cost(W) = need`: a funded decumulation year
 * withdraws exactly enough that what's left after tax and penalty (less any
 * RMD money reinvested) plus Social Security is the year's spending. The
 * solver's own tests assert only bounds (`>=`), which no over-withdrawal
 * can fail; these assert the equation itself, through the whole engine.
 *
 * Two properties, because the equation is exact only where nothing is
 * charged after routing:
 *   - Exact: spending equals the budget in every need-sized year that is
 *     funded, has no RMD and no Roth conversion (both are enforced after
 *     routing, a residual gap the year handler documents) and isn't the
 *     year the money runs out.
 *   - Never over: no need-sized year spends more than its budget. A solver
 *     that over-withdraws (the whole-balance failure) shows here, RMD years
 *     included, since RMD money beyond the need is reinvested, not spent.
 *     The RMD is drawn first in the solver's trials too, from its owner's
 *     parts, so a penalized draw beside it is sized for the penalty it pays
 *     (answer key `engine/RX1-R`).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fc from "fast-check";
import { calculateProjection } from "@/lib/pure/engine";
import { RESIDUAL_TOLERANCE } from "@/lib/pure/engine/gross-up-search";
import type {
  EngineDecumulationYear,
  ProjectionInput,
} from "@/lib/pure/engine/types";
import { grossUpWholeBalanceHousehold } from "../fixtures/gross-up-whole-balance";
import { acct, household } from "../fixtures/two-person-household";
import {
  arbitraryHousehold,
  buildHousehold,
  type Shape,
} from "../fixtures/gross-up-households";

const NUM_RUNS = parseInt(process.env.FAST_CHECK_NUM_RUNS ?? "20", 10);
// Spending sums whole-cent figures, which adds no rounding; routing draws the
// target to the cent, and the solve stops within RESIDUAL_TOLERANCE (a cent)
// of the need. The half cent is float slack.
const EPSILON = RESIDUAL_TOLERANCE + 0.005;

function decumulationYears(input: ProjectionInput): EngineDecumulationYear[] {
  return calculateProjection(input).projectionByYear.filter(
    (y): y is EngineDecumulationYear => y.phase === "decumulation",
  );
}

/** The budget sizes the withdrawal (not a portfolio-sized strategy). */
function needSized(years: EngineDecumulationYear[]) {
  return years.filter((y) => !y.withdrawalSized && y.afterTaxNeed > 0);
}

/** Years where the equation must hold exactly (see the file docblock). */
function exactYears(years: EngineDecumulationYear[]) {
  return needSized(years).filter(
    (y) =>
      (y.unmetNeed ?? 0) === 0 &&
      y.rmdAmount === 0 &&
      y.rothConversionAmount === 0 &&
      y.retirementBalance >= 1,
  );
}

function expectExact(years: EngineDecumulationYear[]) {
  for (const y of exactYears(years))
    expect(Math.abs(y.spending - y.projectedExpenses)).toBeLessThan(EPSILON);
}

function expectNeverOver(years: EngineDecumulationYear[]) {
  for (const y of needSized(years))
    expect(y.spending).toBeLessThan(y.projectedExpenses + EPSILON);
}

describe("the gross-up delivers the need", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
  });
  afterAll(() => {
    vi.useRealTimers();
  });

  it("a cent-scale secant slope doesn't withdraw the whole balance (production-path household)", () => {
    const years = decumulationYears(grossUpWholeBalanceHousehold());
    const y2058 = years.find((y) => y.year === 2058)!;
    expect(y2058.afterTaxNeed).toBe(59226.9);
    // The RMD exceeds the grossed-up need: the year withdraws the RMD and
    // reinvests what spending and tax don't use.
    expect(y2058.rmdAmount).toBeCloseTo(103607.93, 2);
    expect(y2058.totalWithdrawal).toBeCloseTo(103607.93, 2);
    expect(y2058.taxCost).toBeCloseTo(10125.68, 2);
    expect(y2058.rmdExcessAmount).toBeCloseTo(34255.35, 2);
    expect(y2058.spending).toBeCloseTo(y2058.projectedExpenses, 2);
    // Never short once the money unlocks: before 59½ (December 2028) every
    // dollar is in Traditional accounts behind the early-withdrawal penalty.
    for (const y of years.filter((r) => r.year >= 2029))
      expect(y.unmetNeedMaterial ?? false).toBe(false);
    expect(years.at(-1)!.retirementBalance).toBeGreaterThan(1_000_000);
  });

  it("that household spends its budget every year, never more", () => {
    const years = decumulationYears(grossUpWholeBalanceHousehold());
    expectExact(years);
    expectNeverOver(years);
  });

  // Percentage routing, where a cent-scale secant slope once sent a year's
  // withdrawal to (nearly) the whole balance: a couple filing jointly and a
  // single head of household.
  const runaways: [string, Shape][] = [
    [
      "MFJ couple, percentage routing",
      {
        twoPeople: true,
        singleFiling: "HOH",
        routing: "percentage",
        annAge: 67,
        boAge: 64,
        annSs: 17796,
        boSs: 4697,
        annSsStart: 65,
        boSsStart: 66,
        annTraditional: 693546,
        annRoth: 68603,
        brokerage: 389328,
        boTraditional: 265469,
        iraPreference: "traditional",
        bracketCeiling: 0.1,
        expenses: 64195,
        inflation: 0,
        returnRate: 0,
      },
    ],
    [
      "HOH single, percentage routing",
      {
        twoPeople: false,
        singleFiling: "HOH",
        routing: "percentage",
        annAge: 70,
        boAge: 80,
        annSs: 30500,
        boSs: 0,
        annSsStart: 64,
        boSsStart: 69,
        annTraditional: 413253,
        annRoth: 299217,
        brokerage: 325281,
        boTraditional: 0,
        iraPreference: "roth",
        bracketCeiling: 0.1,
        expenses: 77244,
        inflation: 0,
        returnRate: 0.08,
      },
    ],
  ];
  it("a percentage split's rounding doesn't spend over the budget (single, RMD years)", () => {
    // 2027's brokerage holds only the RMD money 2026 reinvested: its cut-off
    // share is placed on the 401k and the IRA.
    const years = decumulationYears(
      buildHousehold({
        twoPeople: false,
        singleFiling: "Single",
        routing: "percentage",
        annAge: 77,
        boAge: 60,
        annSs: 44995,
        boSs: 0,
        annSsStart: 62,
        boSsStart: 62,
        annTraditional: 233141,
        annRoth: 11681,
        brokerage: 2,
        boTraditional: 0,
        iraPreference: "roth",
        bracketCeiling: 0.1,
        expenses: 59740,
        inflation: 0,
        returnRate: 0,
      }),
    );
    const y2027 = years.find((y) => y.year === 2027)!;
    expect(y2027.totalWithdrawal).toBe(y2027.targetWithdrawal);
    expectExact(years);
    expectNeverOver(years);
  });

  it("an RMD beside a part whose owner turns 59½ that year is sized as the year draws it", () => {
    // Ann (78) owes an RMD from her IRA; Bo turns 59½ in July 2026, so a draw
    // on Bo's IRA bears the penalty for the months before. The RMD is Ann's
    // in the solver's trials too, so no penalty is priced on it.
    const entry = (
      personId: number,
      personName: string,
      birthYear: number,
    ) => ({
      personId,
      personName,
      birthYear,
      startAge: 70,
      annualAmount: 0,
    });
    const years = decumulationYears(
      household(
        [acct("Ann IRA", "ira", 400_000, 1), acct("Bo IRA", "ira", 400_000, 2)],
        {
          socialSecurityEntries: [entry(1, "Ann", 1948), entry(2, "Bo", 1967)],
          perPersonBirthYears: [1948, 1967],
        },
        {
          withdrawalSplits: {
            "401k": 0,
            "403b": 0,
            ira: 1,
            brokerage: 0,
            hsa: 0,
          },
        },
      ),
    );
    expect(years.find((y) => y.year === 2026)!.rmdAmount).toBeGreaterThan(0);
    expectNeverOver(years);
  });

  it.each(runaways)(
    "%s: spends its budget every year, never more",
    (_, shape) => {
      const years = decumulationYears(buildHousehold(shape));
      expectExact(years);
      expectNeverOver(years);
    },
  );

  it("every exact year spends its budget, across households", () => {
    fc.assert(
      fc.property(arbitraryHousehold, (input) =>
        expectExact(decumulationYears(input)),
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("no year spends more than its budget, across households", () => {
    fc.assert(
      fc.property(arbitraryHousehold, (input) =>
        expectNeverOver(decumulationYears(input)),
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
