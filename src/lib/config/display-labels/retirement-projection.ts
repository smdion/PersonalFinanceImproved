// Retirement projection labels: the projected brokerage, the projection
// table's unmet-need and household-draw notes and retirement salary cell,
// and the bridge's sources.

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
