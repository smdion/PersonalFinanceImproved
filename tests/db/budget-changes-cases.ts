/**
 * Invented rows for the budget changes tag's tests (restore, SQLite and
 * PostgreSQL migrators): two people (the second is primary), two Retirement
 * Profiles and four per-person budget changes, one year held by both people.
 */
export const TAG = "0031_v0112_budget_changes";

export const PEOPLE = [
  { id: 1, name: "Person One", is_primary_user: false },
  { id: 2, name: "Person Two", is_primary_user: true },
];

export const PROFILES = [
  { id: 1, name: "Current Retirement" },
  { id: 2, name: "Retire Early" },
];

/** As stored: monthly amounts, typed as today's figures. */
export const OLD_ROWS = [
  {
    id: 21,
    person_id: 1,
    projection_year: 2040,
    override_monthly_budget: "4000.00",
    notes: "Downsize",
  },
  {
    id: 22,
    person_id: 2,
    projection_year: 2040,
    override_monthly_budget: "5000.00",
    notes: "Travel",
  },
  {
    id: 23,
    person_id: 1,
    projection_year: 2045,
    override_monthly_budget: "3500.00",
    notes: null,
  },
  {
    id: 24,
    person_id: 2,
    projection_year: 2050,
    override_monthly_budget: "3000.00",
    notes: null,
  },
];

/** Each profile's changes after the tag, by year, as numbers. */
export const AFTER_PER_PROFILE = [
  { year: 2040, monthly: 5000, notes: "Travel" },
  { year: 2045, monthly: 3500, notes: null },
  { year: 2050, monthly: 3000, notes: null },
];

/** Every profile's changes after the tag, in (profile, year) order. */
export const AFTER = PROFILES.flatMap((p) =>
  AFTER_PER_PROFILE.map((c) => ({ profileId: p.id, ...c })),
);

export const NOTES = [
  "budget changes copied: 6 (3 years onto each of 2 Retirement profiles)",
  "years with more than one person's budget change: 1 (the primary person's, else the lowest person id's, is copied)",
  "budget changes left in retirement_budget_overrides, unread: 4 (not copied: 1, of them without a readable year or amount: 0)",
];
