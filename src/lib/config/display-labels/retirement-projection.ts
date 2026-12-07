// Retirement projection labels: the projected brokerage, the table's notes (unmet need,
// household draw, pay left out, no raise rate, a budget typed too early) and salary cell, the
// bridge's sources, a lump sum's note when it picks no account, and the Simulation's figures.
import {
  DEFAULT_SIMULATION_INFLATION_RISK,
  SHORTFALL_MATERIALITY,
  SIMULATION_DEFAULT_TRIALS,
} from "@/lib/constants";
import { formatList } from "@/lib/utils/format-list";

/** The Simulation's figures the methodology pages state, read from the constants that set
 *  them. `shortfallFloor`: a year's shortfall counts as unmet need only above it. */
export const SIMULATION_METHOD_FIGURES = {
  trials: String(SIMULATION_DEFAULT_TRIALS),
  inflationSpread: `${Math.round(DEFAULT_SIMULATION_INFLATION_RISK.stdDev * 1000) / 10}%`,
  shortfallFloor: `$${SHORTFALL_MATERIALITY.minimum} or ${Math.round(SHORTFALL_MATERIALITY.shareOfNeed * 100)}% of the year's need`,
} as const;

/** The projection-only retirement brokerage the engine declares when the
 *  household has no Retirement brokerage (engine/opening-state.ts). */
export const PROJECTED_RETIREMENT_BROKERAGE_LABEL =
  "Retirement brokerage (projected)";

/** Each unmet-need part's noun and tooltip line: they overlap, never added. */
export const UNMET_PART_LABEL = {
  penaltyAvoided: "penalty-locked money",
  nonRetirement: "Portfolio money",
} as const;
export const UNMET_PART_LINE = {
  penaltyAvoided: `· ${UNMET_PART_LABEL.penaltyAvoided} could cover`,
  nonRetirement: `· ${UNMET_PART_LABEL.nonRetirement} could cover`,
} as const;

/** The household facts a retirement year's withdrawal total names beside
 *  one person's draws under a person filter. */
export const HOUSEHOLD_DRAW_NOTE = {
  tax: "Household tax on its draws",
  short: "The household drew less than its target",
  others:
    "Social Security, RMD, unmet need, budget and lump sums here are the household's",
} as const;

/** The projection table's salary cell in a retirement year: no pay, a split
 *  year's work-months pay, or that pay under a person filter when the
 *  engine doesn't keep it per person. */
export const RETIREMENT_SALARY_TOOLTIP = {
  none: "No salary income during retirement",
  workPay: "Pay for the work months, not drawn for spending",
  notByPerson: "This year's work pay isn't split by person",
} as const;

/** Why a lump sum picks no single account, by the engine's reason. */
const UNRESOLVED_LUMP_SUM_REASON = {
  accountGone: (name?: string) =>
    name ? `its saved account "${name}" is gone` : "its saved account is gone",
  nameMatchesNone: (name?: string) => `no account is named "${name}"`,
  nameMatchesSeveral: (name?: string) => `several accounts are named "${name}"`,
} as const;

/** The Retirement page's note on a lump sum that picks no single account:
 *  the lump sum, why, and the accounts that share it by balance. `shown`
 *  holds the formatted amount and the accounts' labels (tax side: two-sided types). */
export function unresolvedLumpSumNote(
  lumpSum: {
    year: number;
    reason: keyof typeof UNRESOLVED_LUMP_SUM_REASON;
    targetAccountName?: string;
    label?: string;
  },
  shown: {
    amount: string;
    typeLabel: string;
    sideLabel: string | null;
    parentLabel: string;
  },
): string {
  const named = lumpSum.label ? `Lump sum "${lumpSum.label}"` : "A lump sum";
  const why = UNRESOLVED_LUMP_SUM_REASON[lumpSum.reason](
    lumpSum.targetAccountName,
  );
  const type = shown.sideLabel
    ? `${shown.sideLabel} ${shown.typeLabel}`
    : shown.typeLabel;
  return `${named} of ${shown.amount} in ${lumpSum.year} matches no single account: ${why}. It is shared by balance among the ${type} accounts in ${shown.parentLabel}.`;
}

/** The note on year 0 when it is the retirement year and paid, but no job ends in it
 *  (the row's `payLeftOut`). */
export const PAY_LEFT_OUT_NOTE =
  "No job ends this year, so Ledgr treats this whole year as retired and leaves out this year's pay. To split the year, set the job's end date.";

/** The projection's note when the Retirement budget names a deleted Budget Profile. */
export const GONE_RETIREMENT_BUDGET_PROFILE_NOTE =
  "The Budget Profile picked for the Retirement budget no longer exists, so retirement spends today's Budget. Pick a Budget Profile or type an amount for the Retirement budget.";

/** A raise rate with none stored, where a screen shows the rate. */
export const RAISE_RATE_NOT_SET = "Not set";

/** The note for a person with no raise rate stored: their pay grows by none. */
export const missingRaiseRateNote = (name: string) =>
  `${name} has no pre-retirement raise set in this retirement profile, so their pay doesn't grow. Set it on the Retirement page.`;

/** The note for budget figures typed for years before the projection's first year: it never
 *  spends them. */
export const pastTypedBudgetNote = (
  years: readonly number[],
  firstYear: number,
) =>
  years.length === 1
    ? `The budget typed for ${years[0]} comes before this projection starts in ${firstYear}, so the projection doesn't spend it. Type it for ${firstYear} or later to count it.`
    : `The budgets typed for ${formatList(years.map(String))} come before this projection starts in ${firstYear}, so the projection doesn't spend them. Type them for ${firstYear} or later to count them.`;

/** Where penalty-free money sits at the start of the retirement bridge
 *  (lib/pure/retirement/retirement-bridge.ts). */
export const BRIDGE_SOURCE_LABELS: Record<
  "brokerage" | "roth" | "workplacePlan" | "traditionalIra" | "other",
  string
> = {
  brokerage: "Brokerage",
  roth: "Roth",
  workplacePlan: "Workplace plan (Rule of 55)",
  traditionalIra: "Traditional IRA",
  other: "Other",
};

/** What the hero's baseline is: the main projection at the stored return rates,
 *  or, in the Coast FIRE and Rate-Seeded views, the Simulation's own line at the
 *  mix's median rate. */
export const BASELINE_RATE_NOTE = {
  storedRates: "fixed returns",
  simulationLine: "median rate",
} as const;

/** A Rate-Seeded retirement's budget line: its spending comes from the rate, not a budget. */
export const RATE_SPENDING_SOURCE_LABEL = "Initial Withdrawal Rate";

/** The Taxes in Retirement switch for Waterfall's Traditional cap at the Bracket Ceiling. */
export const ROTH_BRACKET_OVERLAY_LABEL = "Roth Bracket Overlay";
export const ROTH_BRACKET_OVERLAY_HELP =
  "ON: Waterfall stops drawing Traditional money at the Bracket Ceiling's bracket, then draws the rest in your Withdrawal Order. OFF: Waterfall draws in your Withdrawal Order alone. It has no effect in Bracket Filling or Percentage routing.";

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

/** A retiree's "unreachable" Coast FIRE verdict: the plan fails, not
 *  contributions falling short. One caption for the card, tile and note. */
export const RETIRED_PLAN_FAILS = "Already retired: the plan doesn't pass";
