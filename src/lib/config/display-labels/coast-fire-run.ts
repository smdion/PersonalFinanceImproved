// The Coast FIRE Simulation run's labels and the Scenario group's help, apart from the
// display-labels index so the pages that read other retirement labels don't bundle them.

/** The Coast FIRE scenario the Simulation's own answer draws: its age, today, not reachable, or
 *  null before the run. The card's headline also weighs Baseline's answer, so it can differ. */
export type CoastFireScenarioRun = number | "today" | "unreachable" | null;

/** A Coast FIRE Simulation result as the scenario it draws; null before the run. */
export function coastFireScenarioRun(
  run:
    | {
        status: "found" | "already_coast" | "unreachable";
        coastFireAge: number | null;
      }
    | null
    | undefined,
): CoastFireScenarioRun {
  if (run?.status === "found") return run.coastFireAge;
  if (run?.status === "already_coast") return "today";
  return run?.status === "unreachable" ? "unreachable" : null;
}

/** The Coast FIRE Simulation run's words: the card before and after the run, the first Scenario
 *  button's label, and Coast FIRE (Today)'s tooltip when the run's answer is today. */
export const COAST_FIRE_RUN_LABELS = {
  notRun: "Simulated: not run yet",
  run: "Run",
  baselineOnly: (answer: string) => `Baseline: ${answer}`,
  baselineAlready: "already there",
  lastRun: (ago: string) => `Simulated, last run ${ago}`,
  scenario: (run: CoastFireScenarioRun, ageLabel: (age: number) => string) =>
    run === "today"
      ? "Coast FIRE today"
      : run === "unreachable"
        ? "Coast FIRE: not reachable"
        : run === null
          ? "Coast FIRE"
          : `Coast FIRE ${ageLabel(run)}`,
  todaySameScenario:
    "The same scenario as Coast FIRE: the simulation says you can stop contributing today.",
} as const;

/** The Scenario group's help, one line per button; Coast FIRE's says whether it is available. */
export const scenarioHelpLines = (coastFireAvailable: boolean): string[] => [
  "Baseline: your projection as configured, with contributions continuing through retirement.",
  coastFireAvailable
    ? "Coast FIRE: contributions zeroed from the earliest year that still passes. Once the simulation has run, this button names the simulation's own answer. The Coast FIRE card can show a later year, since it also weighs Baseline's answer."
    : "Coast FIRE: contributions zeroed from your Coast FIRE year on — the earliest year that still passes. Not yet available.",
  "Coast FIRE (Today): the SAME idea, but stopping right now instead of at the earliest passing age. Use this to see exactly what breaks (and when) if you stopped contributing today — often a shortfall in the years before 59½, which the passing-age view won't show since it's built to avoid it. When the simulation says you can stop today, it is the same scenario as Coast FIRE, so this button is off.",
  'Coast FIRE (Custom): check any age you pick, not just the earliest passing one or today — pick an age and press "Check this age" to see whether it passes.',
  `Initial Rate: an alternate simulation where year 1's spending is set from your Initial Withdrawal Rate setting × starting balance instead of your stated budget or the amount you set — your budget is ignored entirely for the starting point. Every year after that still runs your ACTIVE strategy's own ongoing rules (guardrails, decline schedule, etc.) unchanged — this only changes where the number starts, not how it evolves. Computed on demand when you pick it, so the first switch takes a few seconds. Coast FIRE's simulation runs in the background only with Settings' "Always prefetch Coast FIRE simulations" on.`,
];
