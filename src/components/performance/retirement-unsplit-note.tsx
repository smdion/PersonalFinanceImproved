"use client";

/** The Retirement rollup's missing years, named while its tab is open. */
import { PERF_CATEGORY_RETIREMENT } from "@/lib/config/display-labels";

export function RetirementUnsplitNote({
  activeCategory,
  years,
}: {
  activeCategory: string;
  /** The summary's retirementUnsplitYears. */
  years: readonly number[];
}) {
  if (activeCategory !== PERF_CATEGORY_RETIREMENT || years.length === 0)
    return null;
  return (
    <p className="w-full text-xs text-amber-600">
      No Retirement figure for {years.join(", ")}: a category total there can
      hold an account outside Retirement, and the year has no account rows to
      split it by.
    </p>
  );
}
