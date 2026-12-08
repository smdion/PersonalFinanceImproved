import { describe, it, expect } from "vitest";
import {
  coastFireHeadline,
  coastFireScenario,
  coastFireStopTodayGap,
  type BaselineAnswer,
  type SimulatedAnswer,
} from "@/components/retirement-projection/coast-fire-answer";
import { coastFireAnswerOf } from "../../fixtures/coast-fire-answer";

const SUSTAINABLE = { withdrawalToday: 52_000, expensesToday: 48_000 };

function baseline(
  status: BaselineAnswer["status"],
  coastFireAge: number | null,
  retired = false,
): BaselineAnswer {
  return {
    ...coastFireAnswerOf(status, coastFireAge),
    retired,
    sustainableWithdrawalToday: SUSTAINABLE.withdrawalToday,
    projectedExpensesAtRetirementToday: SUSTAINABLE.expensesToday,
  };
}

function simulated(
  status: SimulatedAnswer["status"],
  coastFireAge: number | null,
  {
    retired = false,
    gapRate = 0,
    gapToday = 0,
  }: { retired?: boolean; gapRate?: number; gapToday?: number } = {},
): SimulatedAnswer {
  return {
    ...coastFireAnswerOf(status, coastFireAge),
    retired,
    stopNowPenaltyAvoidedShortfallRate: gapRate,
    stopNowMedianPenaltyAvoidedShortfallPV: gapToday,
  };
}

describe("coastFireHeadline before the Simulation runs", () => {
  it("has no answer while Baseline's is loading", () => {
    expect(coastFireHeadline(undefined, undefined)).toEqual({ kind: "none" });
  });

  it("marks Baseline's year or 'already' as Baseline's, with its sustainable lines", () => {
    expect(coastFireHeadline(baseline("found", 45), undefined)).toEqual({
      kind: "baseline",
      answer: 45,
      sustainable: SUSTAINABLE,
    });
    expect(coastFireHeadline(baseline("already_coast", 39), undefined)).toEqual(
      { kind: "baseline", answer: "already", sustainable: SUSTAINABLE },
    );
  });

  it("says why Baseline's answer is not reachable: a retiree's plan fails, else contributions are needed", () => {
    expect(coastFireHeadline(baseline("unreachable", null), undefined)).toEqual(
      { kind: "notReachable", why: "needsContributions" },
    );
    expect(
      coastFireHeadline(baseline("unreachable", null, true), undefined),
    ).toEqual({ kind: "notReachable", why: "retiredPlanFails" });
  });
});

describe("coastFireHeadline with only the Simulation's answer", () => {
  it("shows the Simulation's answer with no sustainable lines", () => {
    expect(coastFireHeadline(undefined, simulated("found", 47))).toEqual({
      kind: "age",
      age: 47,
      sustainable: null,
    });
    expect(
      coastFireHeadline(undefined, simulated("already_coast", 39)),
    ).toEqual({ kind: "already", sustainable: null });
  });

  it("gives a retiree's 'not reachable' its reason, and no reason otherwise", () => {
    expect(
      coastFireHeadline(undefined, simulated("unreachable", null)),
    ).toEqual({ kind: "notReachable", why: null });
    expect(
      coastFireHeadline(
        undefined,
        simulated("unreachable", null, { retired: true }),
      ),
    ).toEqual({ kind: "notReachable", why: "retiredPlanFails" });
  });
});

describe("coastFireHeadline once both answers are here", () => {
  it("shows 'already' only when both agree", () => {
    expect(
      coastFireHeadline(
        baseline("already_coast", 39),
        simulated("already_coast", 39),
      ),
    ).toEqual({ kind: "already", sustainable: SUSTAINABLE });
  });

  it("shows the later age when both find one", () => {
    expect(
      coastFireHeadline(baseline("found", 45), simulated("found", 48)),
    ).toEqual({ kind: "age", age: 48, sustainable: SUSTAINABLE });
    expect(
      coastFireHeadline(baseline("found", 50), simulated("found", 48)),
    ).toEqual({ kind: "age", age: 50, sustainable: SUSTAINABLE });
  });

  it("shows Baseline's age when only the Simulation says already", () => {
    expect(
      coastFireHeadline(baseline("found", 45), simulated("already_coast", 39)),
    ).toEqual({ kind: "age", age: 45, sustainable: SUSTAINABLE });
  });

  it("when Baseline says today and the Simulation doesn't, shows the Simulation's age and any material shortfall", () => {
    expect(
      coastFireHeadline(baseline("already_coast", 39), simulated("found", 44)),
    ).toEqual({ kind: "stopTodayFails", age: 44, shortfallToday: null });
    expect(
      coastFireHeadline(
        baseline("already_coast", 39),
        simulated("found", 44, { gapRate: 0.3, gapToday: 80_000 }),
      ),
    ).toEqual({ kind: "stopTodayFails", age: 44, shortfallToday: 80_000 });
  });

  it("is not reachable when either side says so, with the side's reason", () => {
    expect(
      coastFireHeadline(baseline("found", 45), simulated("unreachable", null)),
    ).toEqual({ kind: "notReachable", why: "simulatedFails" });
    expect(
      coastFireHeadline(baseline("unreachable", null), simulated("found", 45)),
    ).toEqual({ kind: "notReachable", why: "needsContributions" });
    expect(
      coastFireHeadline(
        baseline("unreachable", null, true),
        simulated("unreachable", null, { retired: true }),
      ),
    ).toEqual({ kind: "notReachable", why: "retiredPlanFails" });
    // Both unreachable, not retired: Baseline's reason.
    expect(
      coastFireHeadline(
        baseline("unreachable", null),
        simulated("unreachable", null),
      ),
    ).toEqual({ kind: "notReachable", why: "needsContributions" });
  });
});

describe("coastFireStopTodayGap", () => {
  it("is the Simulation's stop-today shortfall once over 5% of trials and above $0, whatever the headline", () => {
    expect(coastFireStopTodayGap(undefined)).toBeNull();
    expect(
      coastFireStopTodayGap(
        simulated("unreachable", null, { gapRate: 0.3, gapToday: 80_000 }),
      ),
    ).toEqual({ rate: 0.3, shortfallToday: 80_000 });
    expect(
      coastFireStopTodayGap(
        simulated("found", 44, { gapRate: 0.05, gapToday: 80_000 }),
      ),
    ).toBeNull();
    expect(
      coastFireStopTodayGap(simulated("found", 44, { gapRate: 0.3 })),
    ).toBeNull();
  });
});

describe("coastFireScenario", () => {
  it("reads the Simulation's own answer, and none before the run", () => {
    expect(coastFireScenario(undefined)).toBeNull();
    expect(coastFireScenario(null)).toBeNull();
    expect(coastFireScenario({ status: "found", coastFireAge: 45 })).toBe(45);
    expect(
      coastFireScenario({ status: "already_coast", coastFireAge: 39 }),
    ).toBe("today");
    expect(
      coastFireScenario({ status: "unreachable", coastFireAge: null }),
    ).toBe("unreachable");
  });
});
