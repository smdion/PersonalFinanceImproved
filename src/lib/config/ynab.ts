/**
 * YNAB's own category groups and categories that aren't household
 * spending — read by the server's YNAB client and by client pages, so they
 * live here, not in the (server-only) client module.
 */
/** YNAB's internal category groups, which a month's detail leaves out. */
export const YNAB_INTERNAL_GROUPS = new Set([
  "Internal Master Category",
  "Hidden Categories",
]);

/** The internal group that holds YNAB's income category, under any name:
 *  kept as the budget's hidden income group. */
export const YNAB_INCOME_GROUP = "Internal Master Category";

/** The internal groups a category list leaves out. */
export const YNAB_DROPPED_GROUPS = new Set(
  [...YNAB_INTERNAL_GROUPS].filter((name) => name !== YNAB_INCOME_GROUP),
);

/** YNAB category names excluded from expense comparisons (system/non-expense categories). */
export const YNAB_EXPENSE_EXCLUDED_CATEGORIES = new Set([
  "Split", // parent of split txns — children carry real categories
  "Inflow: Ready to Assign", // income inflows, not expenses
  "Uncategorized", // unassigned noise until categorized
]);

/** YNAB category groups excluded from expense views (not real spending). */
export const YNAB_EXPENSE_EXCLUDED_GROUPS = new Set([
  "Credit Card Payments", // internal transfers between accounts
]);
