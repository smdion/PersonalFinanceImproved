import {
  COAST_FIRE_ALREADY,
  COAST_FIRE_NOT_REACHABLE,
  coastFireBaselineOnly,
  RETIRED_PLAN_FAILS,
} from "@/lib/config/display-labels";
import type { RouterOutputs } from "@/lib/trpc";
import {
  coastFireHeadline,
  type BaselineAnswer,
  type SimulatedAnswer,
} from "@/lib/pure/retirement/coast-fire-headline";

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
        : COAST_FIRE_NOT_REACHABLE;
    case "baseline":
      return coastFireBaselineOnly(headline.answer, ageLabel);
    case "already":
      return COAST_FIRE_ALREADY;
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
