/**
 * Invented rows for the Retirement budget tag's tests (restore, SQLite and
 * PostgreSQL migrators): two Budget Profiles, two Retirement Profiles and
 * the three app settings the Retirement page stored, as it wrote them (an
 * id, a column and the typed amount as digit text).
 */
export const TAG = "0030_v0112_retirement_budget";

export const BUDGET_PROFILES = [
  { id: 1, name: "Working" },
  { id: 2, name: "Retired" },
];

export const PROFILES = [
  { id: 1, name: "Current Retirement" },
  { id: 2, name: "Retire Early" },
];

/** An unrelated setting, which stays. */
export const OTHER_SETTING = { id: 10, key: "budget_active_column", value: 0 };

export const SETTINGS = [
  { id: 11, key: "retirement_dec_budget_profile_id", value: 2 },
  { id: 12, key: "retirement_decumulation_budget_column", value: 1 },
  { id: 13, key: "retirement_dec_expense_override", value: "90000" },
];

/** Every Retirement Profile after the tag, as numbers. */
export const AFTER = { budgetProfileId: 2, column: 1, amount: 90_000 };
