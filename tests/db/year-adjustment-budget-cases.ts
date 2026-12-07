/**
 * Invented relocation year adjustments for the year-adjustment-budget tag: each stored kind
 * before the tag, and as the tag stores it. Profile 1 exists in the tests' totals; 999 does not.
 * Amounts are invented.
 */
export { YEAR_ADJUSTMENT_BUDGET_TAG as TAG } from "@/lib/db/migrate/v0113-year-adjustment-budget";

/** [kind, stored before the tag, stored after it]. */
export const ADJUSTMENTS: [
  string,
  Record<string, unknown>,
  Record<string, unknown>,
][] = [
  [
    "S1 typed only",
    { year: 2028, monthlyExpenses: 3500, notes: "kept" },
    { year: 2028, monthlyExpenses: 3500, notes: "kept" },
  ],
  [
    "S2 profile and column, the UI's $0",
    { year: 2029, monthlyExpenses: 0, profileId: 1, budgetColumn: 1 },
    { year: 2029, monthlyExpenses: 0, budget: { profileId: 1, column: 1 } },
  ],
  [
    "S2 profile and column, an older client's amount",
    { year: 2030, monthlyExpenses: 1234, profileId: 1, budgetColumn: 0 },
    { year: 2030, monthlyExpenses: 1234, budget: { profileId: 1, column: 0 } },
  ],
  [
    "S3 profile with no column",
    { year: 2031, monthlyExpenses: 0, profileId: 1 },
    { year: 2031, monthlyExpenses: 0, budget: { profileId: 1, column: null } },
  ],
  [
    "S4 column with no profile",
    { year: 2032, monthlyExpenses: 800, budgetColumn: 2 },
    { year: 2032, monthlyExpenses: 800, budgetColumn: 2 },
  ],
  [
    "S5 profile id 0",
    { year: 2033, monthlyExpenses: 0, profileId: 0, budgetColumn: 0 },
    { year: 2033, monthlyExpenses: 0, budget: { profileId: 0, column: 0 } },
  ],
  [
    "S5 gone profile",
    { year: 2034, monthlyExpenses: 0, profileId: 999, budgetColumn: 0 },
    { year: 2034, monthlyExpenses: 0, budget: { profileId: 999, column: 0 } },
  ],
  [
    "S6 typed below $0",
    { year: 2035, monthlyExpenses: -100 },
    { year: 2035, monthlyExpenses: -100 },
  ],
  [
    "S7 a column that is not a whole number",
    { year: 2036, monthlyExpenses: 0, profileId: 1, budgetColumn: 1.5 },
    { year: 2036, monthlyExpenses: 0, budget: { profileId: 1, column: 1.5 } },
  ],
];

/** The stored kinds a Relocation query takes (S7 is refused at its input, before and after). */
export const READABLE = ADJUSTMENTS.filter(([kind]) => !kind.startsWith("S7"));

/** A stored scenario's params holding `adjustments`, its other fields invented. */
export const params = (adjustments: readonly Record<string, unknown>[]) => ({
  currentProfileId: 1,
  currentBudgetColumn: 0,
  currentExpenseOverride: null,
  relocationProfileId: 1,
  relocationBudgetColumn: 0,
  relocationExpenseOverride: 4000,
  yearAdjustments: adjustments,
  largePurchases: [],
  currentContributionProfileId: null,
  relocationContributionProfileId: null,
  moveYear: null,
});

/** Two scenarios: every kind before the tag, and one with nothing to convert. */
export const SCENARIOS = [
  {
    id: 1,
    name: "Invented all kinds",
    before: params(ADJUSTMENTS.map(([, before]) => before)),
    after: params(ADJUSTMENTS.map(([, , after]) => after)),
  },
  {
    id: 2,
    name: "Invented typed only",
    before: params([ADJUSTMENTS[0]![1]]),
    after: params([ADJUSTMENTS[0]![2]]),
  },
];
