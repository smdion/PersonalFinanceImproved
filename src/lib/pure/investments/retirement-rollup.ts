/** The Performance page's Retirement rollup: every account counted by its own
 *  stored parent category, whatever its type. */
import { computeReturn, sumAccounts, sumAnnualRows } from "./returns";
import { isRetirementParent } from "@/lib/config/account-types";
import {
  accountTypeToPerformanceCategory,
  FULLY_RETIREMENT_PERF_CATEGORIES,
  PERF_CATEGORY_PORTFOLIO,
  PERF_CATEGORY_RETIREMENT,
} from "@/lib/config/display-labels";
import { getEffectiveCategory } from "./annual-rollups";
import type { performanceAnnualRows } from "./performance-annual-rows";

type CategoryRow = ReturnType<
  typeof performanceAnnualRows
>["annualRows"][number];
type Accounts = Parameters<typeof performanceAnnualRows>[1];
type Flows = ReturnType<typeof sumAccounts>;
type LifetimeField =
  "lifetimeGains" | "lifetimeContributions" | "lifetimeMatch";

/** A Retirement rollup row. It has no lifetime of its own: a category's stored
 *  lifetime splits by parent only if its whole history does. */
export type RetirementRollupRow = Omit<CategoryRow, LifetimeField> &
  Record<LifetimeField, null>;

const FLOWS: readonly (keyof Flows)[] = [
  "beginBal",
  "contribs",
  "gainLoss",
  "endBal",
  "employer",
  "distributions",
  "fees",
  "rollovers",
];

/** Its account rows add up to the stored row, every flow to the cent. */
function coveredBy(row: CategoryRow, own: Accounts): boolean {
  const stored = sumAnnualRows([row]);
  const sums = sumAccounts(own);
  return FLOWS.every((k) => Math.abs(stored[k] - sums[k]) < 0.005);
}

/** The category rows plus one Retirement row per year. A category with every
 *  account on its type's side counts by its stored row, a mixed one by its
 *  Retirement accounts; a mixed row its accounts don't cover is unsplit, named. */
export function withRetirementRollup(
  annualRows: readonly CategoryRow[],
  accounts: Accounts,
  performanceLookups: Parameters<typeof performanceAnnualRows>[2],
  currentYear: number | null,
): {
  annualRows: (CategoryRow | RetirementRollupRow)[];
  unsplitYears: number[];
} {
  const categoryOf = (a: Accounts[number]) =>
    getEffectiveCategory(a, performanceLookups);
  const retirementByType: readonly string[] = FULLY_RETIREMENT_PERF_CATEGORIES;
  const mixed = new Set<string>();
  const place = (
    category: string,
    parentCategory: Parameters<typeof isRetirementParent>[0],
  ) => {
    if (
      isRetirementParent(parentCategory) !== retirementByType.includes(category)
    )
      mixed.add(category);
  };
  for (const m of performanceLookups.values())
    place(accountTypeToPerformanceCategory(m.accountType), m.parentCategory);
  for (const a of accounts) place(categoryOf(a), a.parentCategory);

  const categoryRows = annualRows.filter(
    (r) => r.category !== PERF_CATEGORY_RETIREMENT,
  );
  const typeRows = categoryRows.filter(
    (r) => r.category !== PERF_CATEGORY_PORTFOLIO,
  );
  const years = [...new Set(typeRows.map((r) => r.year))].sort((a, b) => a - b);
  const rollup: RetirementRollupRow[] = [];
  const unsplitYears: number[] = [];
  for (const year of years) {
    const parts: Flows[] = [];
    let unsplit = false;
    for (const row of typeRows.filter((r) => r.year === year)) {
      if (!mixed.has(row.category)) {
        if (retirementByType.includes(row.category))
          parts.push(sumAnnualRows([row]));
        continue;
      }
      const own = accounts.filter(
        (a) => a.year === year && categoryOf(a) === row.category,
      );
      const inRollup = own.filter((a) => isRetirementParent(a.parentCategory));
      if (!coveredBy(row, own)) unsplit = true;
      else if (inRollup.length > 0) parts.push(sumAccounts(inRollup));
    }
    if (unsplit) {
      unsplitYears.push(year);
      continue;
    }
    if (parts.length === 0) continue;
    const total = (k: keyof Flows) => parts.reduce((s, p) => s + p[k], 0);
    const beginning = total("beginBal");
    const contributions = total("contribs");
    const gainLoss = total("gainLoss");
    const distributions = total("distributions");
    const fees = total("fees");
    const rollovers = total("rollovers");
    rollup.push({
      id: -1,
      year,
      category: PERF_CATEGORY_RETIREMENT,
      beginningBalance: beginning,
      totalContributions: contributions,
      yearlyGainLoss: gainLoss,
      endingBalance: total("endBal"),
      annualReturnPct: computeReturn(
        beginning,
        contributions,
        gainLoss,
        distributions,
        fees,
        rollovers,
      ),
      employerContributions: total("employer"),
      distributions,
      fees,
      rollovers,
      lifetimeGains: null,
      lifetimeContributions: null,
      lifetimeMatch: null,
      isCurrentYear: year === currentYear,
      isFinalized:
        categoryRows.find((r) => r.year === year)?.isFinalized ?? false,
    });
  }
  return {
    annualRows: [...categoryRows, ...rollup].sort((a, b) => a.year - b.year),
    unsplitYears,
  };
}
