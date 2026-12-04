/** Finalizing a year's category-only rows and its Portfolio row (portfolioRow). */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import {
  isRollupCategory,
  PERF_CATEGORY_PORTFOLIO,
} from "@/lib/config/display-labels";
import {
  latestByCategory,
  portfolioRow,
  resolveCategoryValues,
  type CategoryOverride,
  type YearRow,
} from "@/lib/pure/investments/year-row-values";
import { finalizedAnnualFields } from "@/lib/pure/investments/finalize-year";

type AnnualRow = typeof schema.annualPerformance.$inferSelect;

/** A category row with no account rows takes the figures the user reviewed,
 *  else is finalized as it stands; then the Portfolio row adds every category.
 *  Reviewed figures for a category the year has no row or accounts for are refused. */
export async function finalizePortfolio(
  tx: DbOrTx,
  year: number,
  finalized: ReadonlyMap<string, YearRow>,
  yearRows: readonly AnnualRow[],
  earlierRows: readonly AnnualRow[],
  overrides: ReadonlyMap<string, CategoryOverride>,
): Promise<void> {
  for (const category of overrides.keys())
    if (
      !finalized.has(category) &&
      !yearRows.some((r) => r.category === category)
    )
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `${year} has no ${category} row and no ${category} accounts, so its reviewed figures can't be stored.`,
      });
  const earlier = latestByCategory(earlierRows);
  const categories = new Map(finalized);
  for (const r of yearRows) {
    if (isRollupCategory(r.category) || finalized.has(r.category)) continue;
    const override = overrides.get(r.category);
    const reviewed =
      override && resolveCategoryValues([], override, earlier.get(r.category));
    if (reviewed) categories.set(r.category, reviewed);
    const fields = reviewed
      ? finalizedAnnualFields(reviewed)
      : { isFinalized: true, isCurrentYear: false, isImmutable: true };
    await tx
      .update(schema.annualPerformance)
      .set(fields)
      .where(eq(schema.annualPerformance.id, r.id));
  }
  const fields = finalizedAnnualFields(
    portfolioRow(categories, yearRows, earlierRows),
  );
  await tx
    .insert(schema.annualPerformance)
    .values({ year, category: PERF_CATEGORY_PORTFOLIO, ...fields })
    .onConflictDoUpdate({
      target: [
        schema.annualPerformance.year,
        schema.annualPerformance.category,
      ],
      set: fields,
    });
}
