/** A year's annual_performance rows: the one lifetime rule and the one row
 *  mapper that a category row and the Portfolio row, finalized or open, are
 *  all written by. */
import {
  isRollupCategory,
  PERF_CATEGORY_PORTFOLIO,
} from "@/lib/config/display-labels";
import { toNumber } from "@/lib/utils/numbers";
import { sumBy } from "@/lib/utils/math";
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

/** A stored annual_performance row, as the Portfolio row reads it. */
type StoredRow = CategoryOverride & { year: number };
/** A stored row's year, read as a reviewed row is: its columns as they stand. */
const storedYear = (r: StoredRow) => resolveCategoryValues([], r, undefined);

/** Each category's latest row among `rows`. */
export function latestByCategory<
  R extends { category: AnnualCategory; year: number },
>(rows: readonly R[]): Map<string, R> {
  const latest = new Map<string, R>();
  for (const r of rows) {
    const seen = latest.get(r.category);
    if (!seen || r.year > seen.year) latest.set(r.category, r);
  }
  return latest;
}

type Lifetime = YearRow["lifetime"];
const eachField = (f: (key: keyof Lifetime) => number): Lifetime => ({
  lifetimeGains: f("lifetimeGains"),
  lifetimeContributions: f("lifetimeContributions"),
  lifetimeMatch: f("lifetimeMatch"),
});

/** History kept only in Portfolio rows before any category row (every one
 *  when there is none): the latest such lifetime less what each category's
 *  first row carried in (lifetime − flows); contributions and match ≥ 0. */
function preCategoryHistory(
  earlier: readonly StoredRow[],
  thisYear: ReadonlyMap<string, YearRow>,
): Lifetime {
  const firsts = new Map<string, StoredRow>();
  for (const r of earlier) {
    const seen = firsts.get(r.category);
    if (!isRollupCategory(r.category) && (!seen || r.year < seen.year))
      firsts.set(r.category, r);
  }
  const first = Math.min(...[...firsts.values()].map((r) => r.year));
  const last = latestByCategory(earlier.filter((r) => r.year < first)).get(
    PERF_CATEGORY_PORTFOLIO,
  );
  const openings = [...firsts.values()].map(storedYear);
  for (const [category, row] of thisYear)
    if (!firsts.has(category)) openings.push(row);
  if (!last) return eachField(() => 0);
  const total = storedYear(last).lifetime;
  const carried = (o: YearRow, k: keyof Lifetime) =>
    o.lifetime[k] - lifetimeAfter(undefined, o.sums)[k]; // lifetime − flows
  return eachField((k) => {
    const rest = total[k] - sumBy(openings, (o) => carried(o, k));
    return k === "lifetimeGains" ? rest : Math.max(0, rest); // gains can be < 0
  });
}

/** The Portfolio row: every account-type category of the year (account rows,
 *  review, else stored row). Its lifetime adds each category's latest lifetime
 *  (a closed one's last), plus preCategoryHistory. */
export function portfolioRow(
  categories: ReadonlyMap<string, YearRow>,
  yearRows: readonly StoredRow[],
  earlier: readonly StoredRow[],
): YearRow {
  const parts = new Map(categories);
  for (const r of yearRows)
    if (!isRollupCategory(r.category) && !parts.has(r.category))
      parts.set(r.category, storedYear(r));
  const lifetimes = [...parts.values()].map((p) => p.lifetime);
  for (const [category, r] of latestByCategory(earlier))
    if (!isRollupCategory(category) && !parts.has(category))
      lifetimes.push(storedYear(r).lifetime);
  lifetimes.push(preCategoryHistory(earlier, parts));
  return {
    sums: [...parts.values()]
      .map((p) => p.sums)
      .reduce(addRollups, sumAccounts([])),
    lifetime: eachField((k) => sumBy(lifetimes, (l) => l[k])),
  };
}
