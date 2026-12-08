/* eslint-disable no-restricted-syntax -- as unknown as casts required to build minimal ProjectionResult/MonteCarloResult fixtures without satisfying every unrelated field of the full engine types */
import { describe, it, expect } from "vitest";
import {
  buildVerdict,
  buildExecutiveSummary,
} from "@/lib/pure/advice/report/executive-summary";
import type { ProjectionResult } from "@/lib/pure/engine/types/index";
import type { MonteCarloResult } from "@/lib/pure/simulation/monte-carlo.types";
import type {
  BaselineAnswer,
  SimulatedAnswer,
} from "@/lib/pure/retirement/coast-fire-headline";
import { coastFireAnswerOf } from "../../../fixtures/coast-fire-answer";

function projectionResult(
  overrides: Partial<ProjectionResult> = {},
): ProjectionResult {
  return {
    projectionByYear: [],
    firstOverflowYear: null,
    firstOverflowAge: null,
    firstOverflowAmount: null,
    retirementDepletionYear: null,
    retirementDepletionAge: null,
    sustainableWithdrawal: 50000,
    firstDecumulationYearStatedNeed: 48000,
    accountDepletions: [],
    warnings: [],
    ...overrides,
  } as unknown as ProjectionResult;
}

/** A plan whose retirement money runs out at `age` (the engine's rows:
 *  funded through the year before, $0 left that year and after). */
function depletedAt(age: number, year: number): Partial<ProjectionResult> {
  const row = (a: number, balance: number) => ({
    phase: "decumulation",
    age: a,
    year: year + (a - age),
    retirementBalance: balance,
    afterTaxNeed: 60000,
  });
  return {
    retirementDepletionYear: year,
    retirementDepletionAge: age,
    projectionByYear: [
      row(age - 1, 40000),
      row(age, 0),
      row(age + 1, 0),
    ] as unknown as ProjectionResult["projectionByYear"],
  };
}

function mcResult(overrides: Partial<MonteCarloResult> = {}): MonteCarloResult {
  return {
    successRate: 0.9,
    spendingStabilityRate: 0.9,
    budgetStabilityRate: 0.9,
    penaltyAvoidedShortfallRate: 0,
    medianPenaltyAvoidedShortfallPV: 0,
    medianEndBalance: 500000,
    meanEndBalance: 520000,
    percentileBands: [],
    distributions: {
      terminalBalance: {
        min: 0,
        p5: 0,
        p10: 0,
        p25: 0,
        median: 500000,
        p75: 0,
        p90: 0,
        p95: 0,
        max: 0,
        mean: 0,
        stdDev: 0,
      },
      failureAge: null,
      sustainableWithdrawal: {
        min: 0,
        p5: 0,
        p10: 0,
        p25: 0,
        median: 45000,
        p75: 0,
        p90: 0,
        p95: 0,
        max: 0,
        mean: 0,
        stdDev: 0,
      },
      sustainableWithdrawalPV: {
        min: 0,
        p5: 0,
        p10: 0,
        p25: 0,
        median: 42000,
        p75: 0,
        p90: 0,
        p95: 0,
        max: 0,
        mean: 0,
        stdDev: 0,
      },
    },
    worstCase: { p5FailureAge: null, p5EndBalance: 100000 },
    ...overrides,
  } as unknown as MonteCarloResult;
}

describe("buildVerdict", () => {
  it("is on track when the portfolio never depletes AND the success rate clears the bar", () => {
    const v = buildVerdict(
      projectionResult({ retirementDepletionYear: null }),
      mcResult({ successRate: 0.9 }),
    );
    expect(v.onTrack).toBe(true);
    expect(v.headline).toMatch(/on track/i);
  });

  it("is NOT on track when the deterministic projection depletes, even with a high success rate", () => {
    const v = buildVerdict(
      projectionResult(depletedAt(80, 2065)),
      mcResult({ successRate: 0.95 }),
    );
    expect(v.onTrack).toBe(false);
    expect(v.headline).toMatch(/needs attention/i);
  });

  it("is NOT on track when the success rate is below the threshold, even with no deterministic depletion", () => {
    const v = buildVerdict(
      projectionResult({ retirementDepletionYear: null }),
      mcResult({ successRate: 0.5 }),
    );
    expect(v.onTrack).toBe(false);
  });

  it("never prints a rate below the bar as the bar", () => {
    const summary = buildExecutiveSummary(
      projectionResult({ retirementDepletionYear: null }),
      mcResult({ successRate: 0.898 }),
      {},
    );
    expect(summary.verdict.onTrack).toBe(false);
    expect(summary.narrative).toMatch(/only succeeds 89% of the time/);
  });

  it("judges by the one 90% bar: 87% success needs attention", () => {
    const v = buildVerdict(
      projectionResult({ retirementDepletionYear: null }),
      mcResult({ successRate: 0.87 }),
    );
    expect(v.onTrack).toBe(false);
  });
});

describe("buildExecutiveSummary", () => {
  it("does not read as alarmist for a genuinely on-track plan", () => {
    const summary = buildExecutiveSummary(
      projectionResult({ retirementDepletionYear: null }),
      mcResult({ successRate: 0.92 }),
      {},
    );
    expect(summary.verdict.onTrack).toBe(true);
    // "not projected to run out" (a reassuring, hedged negative) is fine —
    // an unqualified claim that the plan *will* deplete is not.
    expect(summary.narrative).not.toMatch(
      /portfolio is projected to (run out|be depleted)/i,
    );
  });

  it("does not read as falsely reassuring for a depleted plan", () => {
    const summary = buildExecutiveSummary(
      projectionResult(depletedAt(78, 2060)),
      mcResult({ successRate: 0.4 }),
      {},
    );
    expect(summary.verdict.onTrack).toBe(false);
    expect(summary.narrative).toMatch(/runs out at age 78/);
    expect(
      summary.keyNumbers.find((k) => /runs out/i.test(k.label))?.value,
    ).toBe("2060");
  });

  describe("the Coast FIRE line says what the Retirement card says", () => {
    const ageLabel = (age: number) => `${age + 1980} (Alex, ${age})`;
    const baseline = (
      status: BaselineAnswer["status"],
      age: number | null,
      retired = false,
    ): BaselineAnswer => ({
      ...coastFireAnswerOf(status, age),
      retired,
      sustainableWithdrawalToday: 52_000,
      projectedExpensesAtRetirementToday: 48_000,
    });
    const simulated = (
      status: SimulatedAnswer["status"],
      age: number | null,
      retired = false,
    ): SimulatedAnswer => ({
      ...coastFireAnswerOf(status, age),
      retired,
      stopNowPenaltyAvoidedShortfallRate: 0,
      stopNowMedianPenaltyAvoidedShortfallPV: 0,
    });
    const line = (
      b: BaselineAnswer | undefined,
      s: SimulatedAnswer | undefined,
    ) =>
      buildExecutiveSummary(projectionResult(), mcResult(), {
        coastFire: { baseline: b, simulated: s, ageLabel },
      }).coastFireLine;

    it("before the Simulation runs, marks Baseline's year as Baseline's", () => {
      expect(line(baseline("found", 52), undefined)).toBe(
        "Baseline: contributions could stop in 2032 (Alex, 52) and retirement would still work, on average returns (the Simulation can be stricter).",
      );
    });

    it("says 'today' for Baseline's 'already', never today's age", () => {
      const text = line(baseline("already_coast", 45), undefined);
      expect(text).toMatch(/^Baseline: contributions could stop today /);
      expect(text).not.toMatch(/45/);
    });

    it("after the run, gives the later of the two years, unmarked", () => {
      expect(line(baseline("found", 52), simulated("found", 55))).toBe(
        "Contributions could stop in 2035 (Alex, 55) and retirement would still work, on average returns and in the Simulation.",
      );
    });

    it("says 'today' when both answers say so", () => {
      expect(
        line(baseline("already_coast", 45), simulated("already_coast", 45)),
      ).toMatch(/^Contributions could stop today /);
    });

    it("gives the Simulation's year when stopping today fails only there", () => {
      expect(
        line(baseline("already_coast", 45), simulated("found", 48)),
      ).toMatch(/^Contributions could stop in 2028 \(Alex, 48\) /);
    });

    it("says why it isn't reachable", () => {
      expect(line(baseline("found", 52), simulated("unreachable", null))).toBe(
        "Your projection works on average returns, but not in the Simulation.",
      );
      expect(line(baseline("unreachable", null), undefined)).toBe(
        "Your projection needs contributions all the way to retirement.",
      );
      expect(line(baseline("unreachable", null, true), undefined)).toBe(
        "Already retired: the plan doesn't pass.",
      );
    });

    it("has no line without an answer", () => {
      expect(line(undefined, undefined)).toBeUndefined();
      expect(
        buildExecutiveSummary(projectionResult(), mcResult(), {}).coastFireLine,
      ).toBeUndefined();
    });
  });

  it("key numbers include the simulation success rate and sustainable spending", () => {
    const summary = buildExecutiveSummary(projectionResult(), mcResult(), {});
    const labels = summary.keyNumbers.map((k) => k.label);
    expect(labels).toContain("Simulation success rate");
    expect(labels.some((l) => /sustainable/i.test(l))).toBe(true);
  });

  it("omits the depletion-age key number when the portfolio never depletes", () => {
    const summary = buildExecutiveSummary(
      projectionResult({ retirementDepletionAge: null }),
      mcResult(),
      {},
    );
    expect(
      summary.keyNumbers.some((k) => /runs out|falls short/i.test(k.label)),
    ).toBe(false);
  });
});
