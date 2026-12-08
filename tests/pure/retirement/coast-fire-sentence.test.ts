import { describe, it, expect } from "vitest";
import { coastFireSentence } from "@/lib/pure/retirement/coast-fire-sentence";
import { RETIRED_PLAN_FAILS } from "@/lib/config/display-labels";
import { COAST_FIRE_SENTENCES } from "@/lib/config/display-labels/coast-fire-sentences";

const stopLabel = (age: number) => `2031 (Alex, ${age})`;
const sustainable = { withdrawalToday: 40000, expensesToday: 38000 };

describe("coastFireSentence", () => {
  it("marks Baseline's year as Baseline's before the run", () => {
    expect(
      coastFireSentence(
        { kind: "baseline", answer: 52, sustainable },
        stopLabel,
      ),
    ).toBe(COAST_FIRE_SENTENCES.baseline("in 2031 (Alex, 52)"));
  });

  it("says 'today' for an answer of already, never an age", () => {
    expect(
      coastFireSentence(
        { kind: "baseline", answer: "already", sustainable },
        stopLabel,
      ),
    ).toBe(COAST_FIRE_SENTENCES.baseline("today"));
    expect(
      coastFireSentence({ kind: "already", sustainable: null }, stopLabel),
    ).toBe(COAST_FIRE_SENTENCES.both("today"));
  });

  it("gives the combined answer's year after the run", () => {
    expect(
      coastFireSentence({ kind: "age", age: 54, sustainable: null }, stopLabel),
    ).toBe(COAST_FIRE_SENTENCES.both("in 2031 (Alex, 54)"));
    expect(
      coastFireSentence(
        { kind: "stopTodayFails", age: 55, shortfallToday: null },
        stopLabel,
      ),
    ).toBe(COAST_FIRE_SENTENCES.both("in 2031 (Alex, 55)"));
  });

  it("says why the answer isn't reachable", () => {
    expect(
      coastFireSentence(
        { kind: "notReachable", why: "retiredPlanFails" },
        stopLabel,
      ),
    ).toBe(RETIRED_PLAN_FAILS);
    expect(
      coastFireSentence(
        { kind: "notReachable", why: "simulatedFails" },
        stopLabel,
      ),
    ).toBe(COAST_FIRE_SENTENCES.simulatedFails);
    expect(
      coastFireSentence({ kind: "notReachable", why: null }, stopLabel),
    ).toBe(COAST_FIRE_SENTENCES.needsContributions);
  });

  it("is empty with no answer", () => {
    expect(coastFireSentence({ kind: "none" }, stopLabel)).toBe("");
  });
});
