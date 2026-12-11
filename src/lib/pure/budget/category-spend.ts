/**
 * The Expenses page's comparison: net spending per budget category in two
 * periods, keyed by category id, so a renamed category keeps its money and
 * two categories with one name never share it. A split counts by its parts.
 */
import { UNNAMED_CATEGORY_LABEL } from "@/lib/config/display-labels/budget-api";
import { roundToCents, safeDivide, sumBy } from "@/lib/utils/math";
import { transactionLines, type SyncedTransaction } from "./transaction-lines";

type Period = { start: string; end: string };

/** The cached category list, as far as the comparison reads it. */
export type SpendCategoryGroup = {
  name?: string;
  isIncome?: boolean;
  categories: { id: string; name?: string }[];
};

type Total = {
  /** The listed name; absent for a category the list doesn't hold. */
  listed?: string;
  group?: string;
  /** The latest-dated line's own name, for a category not listed. */
  own: { name: string | null; date: string };
  current: number;
  prior: number;
};

/** Each category's net amount (outflows negative) per period, largest current
 *  first, and the periods' totals. Income groups and excluded names are left
 *  out. Named from the list, else the latest line; one name twice shows the group. */
export function categorySpend(
  transactions: readonly SyncedTransaction[],
  periods: { current: Period; prior: Period },
  groups: readonly SpendCategoryGroup[],
  excludedNames: ReadonlySet<string>,
) {
  const listed = new Map(
    groups.flatMap((g) =>
      g.categories.map((c) => [c.id, { ...c, g }] as const),
    ),
  );
  const within = (date: string, p: Period) => date >= p.start && date <= p.end;
  const totals = new Map<string, Total>();
  for (const line of transactionLines(transactions)) {
    if (!line.categoryId) continue;
    const entry = listed.get(line.categoryId);
    if (entry?.g.isIncome) continue;
    if (excludedNames.has(entry?.name ?? line.categoryName ?? "")) continue;
    const total = totals.get(line.categoryId) ?? {
      listed: entry?.name,
      group: entry?.g.name,
      own: { name: line.categoryName, date: line.date },
      current: 0,
      prior: 0,
    };
    if (line.categoryName && line.date >= total.own.date)
      total.own = { name: line.categoryName, date: line.date };
    if (within(line.date, periods.current)) total.current += line.amount;
    else if (within(line.date, periods.prior)) total.prior += line.amount;
    totals.set(line.categoryId, total);
  }

  const shown = [...totals]
    .map(([id, t]) => ({
      id,
      name: t.listed ?? t.own.name ?? UNNAMED_CATEGORY_LABEL,
      group: t.group,
      current: roundToCents(t.current),
      prior: roundToCents(t.prior),
    }))
    .filter((t) => t.current !== 0 || t.prior !== 0);
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const t of shown) (seen.has(t.name) ? repeated : seen).add(t.name);
  const categories = shown
    .map(({ id, name, group, current, prior }) => {
      const diff = roundToCents(current - prior);
      const ratio = safeDivide(diff, Math.abs(prior), null);
      return {
        id,
        name: repeated.has(name) && group ? `${name} (${group})` : name,
        current,
        prior,
        diff,
        percentChange: ratio === null ? null : ratio * 100,
      };
    })
    .sort((a, b) => Math.abs(b.current) - Math.abs(a.current));
  const sum = (key: "current" | "prior") =>
    roundToCents(sumBy(categories, (c) => c[key]));
  return {
    categories,
    total: { current: sum("current"), prior: sum("prior") },
  };
}
