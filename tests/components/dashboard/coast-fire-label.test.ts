import { describe, it, expect } from "vitest";
import { coastFireLabel } from "@/components/dashboard/coast-fire-label";
import { coastFireAnswerOf } from "../../fixtures/coast-fire-answer";

type Baseline = NonNullable<Parameters<typeof coastFireLabel>[0]>;
type Simulated = NonNullable<Parameters<typeof coastFireLabel>[1]>;
type Status = Baseline["status"];

const age = (a: number) => `age ${a}`;
const baseline = (
  status: Status,
  coastFireAge: number | null,
  retired = false,
): Baseline => ({
  ...coastFireAnswerOf(status, coastFireAge),
  retired,
  sustainableWithdrawalToday: 40000,
  projectedExpensesAtRetirementToday: 38000,
});
const simulated = (
  status: Status,
  coastFireAge: number | null,
  retired = false,
): Simulated => ({
  ...coastFireAnswerOf(status, coastFireAge),
  retired,
  stopNowPenaltyAvoidedShortfallRate: 0,
  stopNowMedianPenaltyAvoidedShortfallPV: 0,
});

describe("coastFireLabel", () => {
  it("says a retiree's unreachable verdict is the plan failing", () => {
    expect(
      coastFireLabel(baseline("unreachable", null, true), undefined, age),
    ).toBe("Already retired: the plan doesn't pass");
    expect(
      coastFireLabel(undefined, simulated("unreachable", null, true), age),
    ).toBe("Already retired: the plan doesn't pass");
  });

  it("keeps 'Not reachable' for a household still working", () => {
    expect(coastFireLabel(baseline("unreachable", null), undefined, age)).toBe(
      "Not reachable",
    );
    expect(
      coastFireLabel(
        baseline("found", 45),
        simulated("unreachable", null),
        age,
      ),
    ).toBe("Not reachable");
  });

  it("marks Baseline's answer as Baseline's before the Simulation runs, as the card does", () => {
    expect(coastFireLabel(baseline("found", 45), undefined, age)).toBe(
      "Baseline: age 45",
    );
    expect(coastFireLabel(baseline("already_coast", 40), undefined, age)).toBe(
      "Baseline: already there",
    );
  });

  it("words the combined answer once the Simulation has run", () => {
    expect(
      coastFireLabel(
        baseline("already_coast", 40),
        simulated("already_coast", 40),
        age,
      ),
    ).toBe("Already Coast");
    expect(
      coastFireLabel(baseline("found", 45), simulated("found", 55), age),
    ).toBe("age 55");
    expect(
      coastFireLabel(
        baseline("already_coast", 40),
        simulated("found", 48),
        age,
      ),
    ).toBe("age 48");
  });

  it("shows a dash when there is no answer", () => {
    expect(coastFireLabel(undefined, undefined, age)).toBe("—");
  });
});
