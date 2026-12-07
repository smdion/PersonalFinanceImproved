import {
  coastFireBaselineOnly,
  RETIRED_PLAN_FAILS,
} from "@/lib/config/display-labels";
import type { RouterOutputs } from "@/lib/trpc";
import {
  coastFireHeadline,
  type BaselineAnswer,
  type SimulatedAnswer,
} from "@/components/retirement-projection/coast-fire-answer";

/** The Retirement card's Coast FIRE headline for these answers, as one line of text. */
export function coastFireLabel(
  baseline: BaselineAnswer | undefined,
  simulated: SimulatedAnswer | undefined,
  ageLabel: (age: number) => string,
): string {
  const headline = coastFireHeadline(baseline, simulated);
  switch (headline.kind) {
    case "none":
      return "—";
    case "notReachable":
      return headline.why === "retiredPlanFails"
        ? RETIRED_PLAN_FAILS
        : "Not reachable";
    case "baseline":
      return coastFireBaselineOnly(headline.answer, ageLabel);
    case "already":
      return "Already Coast";
    case "age":
    case "stopTodayFails":
      return ageLabel(headline.age);
  }
}

/** The Simulation's own answer, or that it hasn't run; nothing when it isn't set up. */
export function coastFireSimulatedNote(
  peek: RouterOutputs["projection"]["computeCoastFireSimulation"] | undefined,
  ageLabel: (age: number) => string,
): string {
  if (peek && "notConfigured" in peek) return "";
  return `(simulated: ${peek?.result ? coastFireLabel(undefined, peek.result, ageLabel) : "not run yet"})`;
}
