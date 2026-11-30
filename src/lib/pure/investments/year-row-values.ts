/** A year's annual_performance rows: the one lifetime rule and the one row
 *  mapper that a category row and the Portfolio row, finalized or open, are
 *  all written by. */
import { toNumber } from "@/lib/utils/numbers";
import {
  addRollups,
  sumAccounts,
  type AccountLike,
  type Rollup,
} from "./returns";
import {
  money,
  rollupColumns,
  rowRollup,
  type AnnualCategory,
} from "./annual-rollups";

/** The previous year's row's lifetime totals, as stored. */
type StoredLifetime = {
  lifetimeGains: string;
  lifetimeContributions: string;
  lifetimeMatch: string;
};

/** A row's lifetime totals after a year: the previous year's plus its flows. */
export function lifetimeAfter(prev: StoredLifetime | undefined, sums: Rollup) {
  return {
    lifetimeGains: toNumber(prev?.lifetimeGains) + sums.gainLoss,
    lifetimeContributions:
      toNumber(prev?.lifetimeContributions) + sums.contribs,
    lifetimeMatch: toNumber(prev?.lifetimeMatch) + sums.employer,
  };
}

/** A row's year: its flows and its lifetime totals. */
export type YearRow = {
  sums: Rollup;
  lifetime: ReturnType<typeof lifetimeAfter>;
};

/** The row's stored columns (flows, return and lifetime): the one mapper. */
export function rowColumns({ sums, lifetime }: YearRow) {
  return {
    ...rollupColumns(sums),
    lifetimeGains: money(lifetime.lifetimeGains),
    lifetimeContributions: money(lifetime.lifetimeContributions),
    lifetimeMatch: money(lifetime.lifetimeMatch),
  };
}

/** A category's figures as the finalize review sends them back. */
export type CategoryOverride = Parameters<typeof rowRollup>[0] &
  StoredLifetime & { category: AnnualCategory };

/** A category's finalized year: the figures the user reviewed, lifetime
 *  included, else its account rows' flows after the previous row. */
export function resolveCategoryValues(
  categoryAccounts: AccountLike[],
  override: CategoryOverride | undefined,
  prev: StoredLifetime | undefined,
): YearRow {
  if (!override) {
    const sums = sumAccounts(categoryAccounts);
    return { sums, lifetime: lifetimeAfter(prev, sums) };
  }
  return {
    sums: rowRollup(override),
    lifetime: {
      lifetimeGains: toNumber(override.lifetimeGains),
      lifetimeContributions: toNumber(override.lifetimeContributions),
      lifetimeMatch: toNumber(override.lifetimeMatch),
    },
  };
}

/** The Portfolio row finalizing writes: a sent Portfolio row as sent, else
 *  the finalized categories' flows and lifetimes added up. */
export function resolvePortfolioValues(
  categories: readonly YearRow[],
  override: CategoryOverride | undefined,
): YearRow {
  if (override) return resolveCategoryValues([], override, undefined);
  return {
    sums: categories.map((c) => c.sums).reduce(addRollups, sumAccounts([])),
    lifetime: {
      lifetimeGains: categories.reduce(
        (s, c) => s + c.lifetime.lifetimeGains,
        0,
      ),
      lifetimeContributions: categories.reduce(
        (s, c) => s + c.lifetime.lifetimeContributions,
        0,
      ),
      lifetimeMatch: categories.reduce(
        (s, c) => s + c.lifetime.lifetimeMatch,
        0,
      ),
    },
  };
}
