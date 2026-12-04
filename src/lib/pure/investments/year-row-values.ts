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
  sumAnnualRows,
  type AccountLike,
  type AnnualRowLike,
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
 *  included, else its account rows' flows after its opening. */
export function resolveCategoryValues(
  categoryAccounts: AccountLike[],
  override: CategoryOverride | undefined,
  prev: StoredRow | undefined,
  own?: StoredRow,
): YearRow {
  if (!override) {
    const sums = sumAccounts(categoryAccounts);
    return { sums, lifetime: lifetimeFrom(prev, own, sums) };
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

/** A row's year with its category and year: stored rows and the page's rows
 *  are each read into this once. */
type DatedRow = YearRow & { category: AnnualCategory; year: number };
const dated = (r: StoredRow): DatedRow => ({
  ...storedYear(r),
  category: r.category,
  year: r.year,
});

/** What a row carried in from before its year: its lifetime less its flows. */
const carriedIn = (o: YearRow): Lifetime =>
  eachField((k) => o.lifetime[k] - lifetimeAfter(undefined, o.sums)[k]);

/** What a category's year opens from, for the page and the writers alike:
 *  its latest earlier row's lifetime, else what its own stored row carried
 *  in, else nothing. */
function openingLifetime(prev?: YearRow, own?: YearRow): Lifetime {
  if (prev) return prev.lifetime;
  return own ? carriedIn(own) : eachField(() => 0);
}

/** A category's lifetime after a year: its opening plus the year's flows. */
export function lifetimeFrom(
  prev: StoredRow | undefined,
  own: StoredRow | undefined,
  sums: Rollup,
): Lifetime {
  const opening = openingLifetime(
    prev && storedYear(prev),
    own && storedYear(own),
  );
  const flows = lifetimeAfter(undefined, sums);
  return eachField((k) => opening[k] + flows[k]);
}

/** Each account-type category's earliest row. */
function firstByCategory<R extends DatedRow>(rows: readonly R[]) {
  const firsts = new Map<string, R>();
  for (const r of rows) {
    const seen = firsts.get(r.category);
    if (!isRollupCategory(r.category) && (!seen || r.year < seen.year))
      firsts.set(r.category, r);
  }
  return firsts;
}

/** History kept only in Portfolio rows before any category row (every one
 *  when there is none): the latest such lifetime less what each category's
 *  first row carried in (lifetime − flows); contributions and match ≥ 0. */
function preCategoryHistory(
  earlier: readonly DatedRow[],
  thisYear: ReadonlyMap<string, YearRow>,
): Lifetime {
  const firsts = firstByCategory(earlier);
  const first = Math.min(...[...firsts.values()].map((r) => r.year));
  const last = latestByCategory(earlier.filter((r) => r.year < first)).get(
    PERF_CATEGORY_PORTFOLIO,
  );
  const openings: YearRow[] = [...firsts.values()];
  for (const [category, row] of thisYear)
    if (!firsts.has(category)) openings.push(row);
  if (!last) return eachField(() => 0);
  const total = last.lifetime;
  const carried = openings.map(carriedIn);
  return eachField((k) => {
    const rest = total[k] - sumBy(carried, (c) => c[k]);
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
  return portfolioOf(categories, yearRows.map(dated), earlier.map(dated));
}

function portfolioOf(
  categories: ReadonlyMap<string, YearRow>,
  yearRows: readonly DatedRow[],
  earlier: readonly DatedRow[],
): YearRow {
  const parts = new Map(categories);
  for (const r of yearRows)
    if (!isRollupCategory(r.category) && !parts.has(r.category))
      parts.set(r.category, r);
  const lifetimes = [...parts.values()].map((p) => p.lifetime);
  for (const [category, r] of latestByCategory(earlier))
    if (!isRollupCategory(category) && !parts.has(category))
      lifetimes.push(r.lifetime);
  lifetimes.push(preCategoryHistory(earlier, parts));
  return {
    sums: [...parts.values()]
      .map((p) => p.sums)
      .reduce(addRollups, sumAccounts([])),
    lifetime: eachField((k) => sumBy(lifetimes, (l) => l[k])),
  };
}

/** A Performance page row: numbers, with its category and year. */
type PageRow = AnnualRowLike & { category: AnnualCategory; year: number };
const pageYear = (r: PageRow): DatedRow => {
  const { lifetimeGains, lifetimeContributions, lifetimeMatch, ...sums } =
    sumAnnualRows([r]);
  const lifetime = { lifetimeGains, lifetimeContributions, lifetimeMatch };
  return { sums, lifetime, category: r.category, year: r.year };
};

/** Each category's opening on the page, Portfolio's too: what its earliest
 *  row, as stored, carried in (carriedIn, the rule finalizing reads). */
export function pageOpenings(rows: readonly PageRow[]): Map<string, Lifetime> {
  const shown = rows.map(pageYear);
  const firsts = firstByCategory(shown);
  const [portfolio] = shown
    .filter((r) => r.category === PERF_CATEGORY_PORTFOLIO)
    .sort((a, b) => a.year - b.year);
  if (portfolio) firsts.set(PERF_CATEGORY_PORTFOLIO, portfolio);
  return new Map(
    [...firsts].map(([c, r]) => [c, openingLifetime(undefined, r)]),
  );
}

/** The page's lifetimes. A finalized stored row keeps its own; an open row
 *  adds its flows to a running total from its category's opening. Then a
 *  Portfolio row in a year with category rows takes portfolioRow's rule. */
export function fillPageLifetimes(
  rows: (PageRow & { isFinalized: boolean })[],
  openings: ReadonlyMap<string, Lifetime>,
  noStoredLifetime: ReadonlySet<PageRow>,
): void {
  const kept = (row: (typeof rows)[number]) =>
    row.isFinalized && !noStoredLifetime.has(row);
  for (const category of new Set(rows.map((r) => r.category))) {
    const ordered = rows
      .filter((r) => r.category === category)
      .sort((a, b) => a.year - b.year);
    let running =
      (!noStoredLifetime.has(ordered[0]!) && openings.get(category)) ||
      eachField(() => 0);
    for (const row of ordered) {
      const flows = lifetimeAfter(undefined, pageYear(row).sums);
      running = kept(row)
        ? eachField((k) => row[k])
        : eachField((k) => running[k] + flows[k]);
      Object.assign(row, running);
    }
  }
  // One snapshot serves: the rule reads only categories and Portfolio rows
  // before any category year, and this pass rewrites neither.
  const shown = rows.map(pageYear);
  const categoryYears = new Set(
    shown.filter((r) => !isRollupCategory(r.category)).map((r) => r.year),
  );
  for (const row of rows)
    if (
      row.category === PERF_CATEGORY_PORTFOLIO &&
      !kept(row) &&
      categoryYears.has(row.year)
    )
      Object.assign(
        row,
        portfolioOf(
          new Map(),
          shown.filter((r) => r.year === row.year),
          shown.filter((r) => r.year < row.year),
        ).lifetime,
      );
}
