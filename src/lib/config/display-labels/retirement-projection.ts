// Retirement projection labels: the projected brokerage, the table's notes (unmet need,
// household draw, pay left out, no raise rate, a budget typed too early), salary cell and unowned
// contribution line, the bridge's sources, an unmatched lump sum and the Simulation's figures.
import {
  DEFAULT_SIMULATION_INFLATION_RISK,
  SHORTFALL_MATERIALITY,
  SIMULATION_DEFAULT_TRIALS,
} from "@/lib/constants";
import { formatList } from "@/lib/utils/format-list";
import { formatPercent } from "@/lib/utils/percent";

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

/** A contribution tooltip's line naming no owner, by its account type: "Employee" only where
 *  the type has an employer side, a payroll plan's. */
export const ownContributionLabel = (type: { isPayrollDeductible: boolean }) =>
  type.isPayrollDeductible ? "Employee" : "Contributions";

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

/** The plan's two growth rates by name. Inflation grows prices, tax brackets and Social
 *  Security; the spending raise grows a raise strategy's retirement spending in dollars,
 *  in place of inflation, and in the Simulation it moves with each year's inflation draw. */
export const RAISE_WORDS = {
  salary: "Salary raise",
  spending: "Spending raise",
  followInflation: "Follow inflation",
  inDollars: "(in dollars)",
  movesWithInflation: "moves with inflation",
} as const;

/** The spending raise's help: what it grows and how it meets inflation, with the plan's rate. */
export const spendingRaiseHelp = (inflation: number) =>
  `Your retirement spending grows by this much each year, in dollars, in place of inflation. Below inflation (${formatPercent(inflation, 2)}), your buying power falls each year; Follow inflation keeps it level. In the Simulation it moves with each year's inflation draw, so the gap holds. Typical: at or a little below inflation.`;

/** The spending raise setting's value: "Follow inflation", or the raise a year in dollars. */
export const raiseSettingText = (raise: number | null) =>
  raise == null
    ? RAISE_WORDS.followInflation
    : `${formatPercent(raise, 2)} a year ${RAISE_WORDS.inDollars}`;

/** Inflation's middle range of yearly draws in a Simulation run: the rate ± one spread. */
export const inflationRangeText = (inflation: number, spread: number) =>
  `2 years in 3: ${formatPercent(inflation - spread, 1)}–${formatPercent(inflation + spread, 1)}`;

/** The spending raise as a screen shows it: "Follow inflation" when none is set; with the
 *  Simulation's inflation spread, the spread it moves with. Rates are fractions. */
export function spendingRaiseText(
  raise: number | null,
  simulationSpread?: number,
): string {
  if (raise == null) return RAISE_WORDS.followInflation;
  const rate = formatPercent(raise, 1);
  return simulationSpread == null
    ? `${rate} ${RAISE_WORDS.inDollars}`
    : `${rate} ± ${formatPercent(simulationSpread, 1)}, ${RAISE_WORDS.movesWithInflation}`;
}

/** The Projection chart tooltip's assumption rows: the plan's rates, then what the Simulation
 *  drew that year. */
export const TOOLTIP_ASSUMPTION_LABELS = {
  planReturn: "Assumed return",
  simulationReturn: "Simulation return",
  inflation: "Inflation",
  simulationInflation: "Simulation inflation",
  simulationRaise: "Simulation spending raise",
  prices: "Prices vs today",
  anchor: "Anchor rate",
} as const;

type MiddleHalf = { p25: number; p50: number; p75: number };

/** A Simulation year's drawn rate: the trials' median, then their middle half. */
export const likelyRateText = ({ p25, p50, p75 }: MiddleHalf) =>
  `${formatPercent(p50, 1)} (likely ${formatPercent(p25, 1)}–${formatPercent(p75, 1)})`;

/** A Simulation year's prices against today: the trials' median, then their middle half. */
export const priceLevelText = ({ p25, p50, p75 }: MiddleHalf) =>
  `×${p50.toFixed(2)} (likely ×${p25.toFixed(2)}–${p75.toFixed(2)})`;

/** A Guyton-Klinger anchor rate, with the Simulation's middle half of the trials' anchors. */
export const anchorRateText = (
  rate: number,
  range?: { p25: number; p75: number },
) =>
  formatPercent(rate, 2) +
  (range
    ? ` (likely ${formatPercent(range.p25, 1)}–${formatPercent(range.p75, 1)})`
    : "");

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
/** A year's budget line when it spends a figure typed for an earlier year of its phase. */
export const carriedSpendingSourceLabel = (year: number) =>
  `Carried from ${year}`;

/** The Taxes in Retirement switch for Waterfall's Traditional cap at the Bracket Ceiling. */
export const ROTH_BRACKET_OVERLAY_LABEL = "Roth Bracket Overlay";
export const ROTH_BRACKET_OVERLAY_HELP =
  "ON: Waterfall stops drawing Traditional money at the Bracket Ceiling's bracket, then draws the rest in your Withdrawal Order. OFF: Waterfall draws in your Withdrawal Order alone. It has no effect in Bracket Filling or Percentage routing.";

/** A retiree's "unreachable" Coast FIRE verdict: the plan fails, not
 *  contributions falling short. One caption for the card, tile and note. */
export const RETIRED_PLAN_FAILS = "Already retired: the plan doesn't pass";

/** The Coast FIRE answers in a word: contributions could stop today, or at no age. */
export const COAST_FIRE_ALREADY = "Already Coast";
export const COAST_FIRE_NOT_REACHABLE = "Not reachable";

/** Baseline's Coast FIRE answer before the Simulation runs, marked as Baseline's. */
export const coastFireBaselineOnly = (
  answer: number | "already",
  ageLabel: (age: number) => string,
) => `Baseline: ${answer === "already" ? "already there" : ageLabel(answer)}`;
