/** Which stored tax year a calendar year reads: one picker for the tax tables and IRS limits. */
import { roundToCents } from "@/lib/utils/math";

/**
 * The newest stored year at or before `year` (`earlier` runs oldest first, `newest` last), else
 * the oldest: a year before every stored one reads the oldest unchanged (never grown backward).
 */
export function storedYearFor<T>(
  earlier: readonly T[],
  newest: T,
  yearOf: (entry: T) => number,
  year: number,
): T {
  if (yearOf(newest) <= year) return newest;
  let picked = earlier[0] ?? newest;
  for (const entry of earlier) if (yearOf(entry) <= year) picked = entry;
  return picked;
}

/** A plan's IRS limits: the newest stored year's, and each stored year before it. */
export type IrsLimitYears = {
  limits: Record<string, number>;
  /** The year `limits` are from. */
  limitsYear: number;
  /** Each stored year before `limitsYear`, oldest first. */
  earlierLimits?: { year: number; limits: Record<string, number> }[];
};

/**
 * The IRS limits `year` reads: its stored year's (`storedYearFor`), grown at `limitGrowthRate`
 * from that year, never backward. `year` is the stored year they come from. The engine's caps
 * (yearCapContext) and the pages' year-0 caps (capContributions) both read this.
 */
export function yearIrsLimits(
  caps: IrsLimitYears,
  year: number,
  limitGrowthRate: number,
): { year: number; limits: Record<string, number> } {
  const stored = storedYearFor(
    caps.earlierLimits ?? [],
    { year: caps.limitsYear, limits: caps.limits },
    (entry) => entry.year,
    year,
  );
  const growth = Math.pow(1 + limitGrowthRate, Math.max(0, year - stored.year));
  if (growth === 1) return stored;
  return {
    year: stored.year,
    limits: Object.fromEntries(
      Object.entries(stored.limits).map(([k, v]) => [
        k,
        roundToCents(v * growth),
      ]),
    ),
  };
}
