/** A hand-built projection year's slice totals, as the engine states them
 *  for a run with entered accounts: each (parent, account type, tax type)'s
 *  sums over its rows, in row order. */
import type { IndividualAccountYearBalance } from "@/lib/pure/accounts/account-balances.types";
import type { EngineYearProjection } from "@/lib/pure/engine/types";

type SliceTotal = EngineYearProjection["sliceTotals"][number];

export function sliceTotalsOfRows(
  rows: IndividualAccountYearBalance[],
): SliceTotal[] {
  const slices = new Map<string, SliceTotal>();
  for (const row of rows) {
    const key = JSON.stringify([row.parentCategory, row.category, row.taxType]);
    const slice = slices.get(key) ?? {
      ...(row.parentCategory !== undefined
        ? { parentCategory: row.parentCategory }
        : {}),
      category: row.category,
      taxType: row.taxType,
      balance: 0,
      contribution: 0,
      employerMatch: 0,
      growth: 0,
      withdrawal: 0,
    };
    slice.balance += row.balance;
    slice.contribution += row.contribution;
    slice.employerMatch += row.employerMatch;
    slice.growth += row.growth;
    slice.withdrawal += row.draw ? row.draw.withdrawal : 0;
    for (const field of [
      "costBasis",
      "intentionalContribution",
      "overflowContribution",
      "rampContribution",
    ] as const) {
      const value = row[field];
      if (value !== undefined) slice[field] = (slice[field] ?? 0) + value;
    }
    slices.set(key, slice);
  }
  return [...slices.values()];
}

/** The year with its slices derived from its rows. */
export function withSliceTotals<
  T extends { individualAccountBalances: IndividualAccountYearBalance[] },
>(year: T): T & { sliceTotals: SliceTotal[] } {
  return {
    ...year,
    sliceTotals: sliceTotalsOfRows(year.individualAccountBalances),
  };
}
