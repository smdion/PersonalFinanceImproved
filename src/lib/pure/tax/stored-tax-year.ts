/** Which stored tax year a calendar year reads: one picker for the tax tables and IRS limits. */
import { roundToCents } from "@/lib/utils/math";
import { toNumber } from "@/lib/utils/numbers";
import {
  IRS_LIMIT_GROWTH_RATE,
  IRS_LIMIT_GROWTH_RATE_MAX,
} from "@/lib/constants";

/**
 * The IRS limit growth rate a stored `irs_limit_growth_rate` setting gives, else the constant.
 * Bounded to [0, MAX]: a NaN or out-of-range rate would compound through every year's limits.
 * `clampedFrom`: the stored rate, when the bound moved it.
 */
export function readIrsLimitGrowthRate(stored: unknown): {
  rate: number;
  clampedFrom?: number;
} {
  const parsed = toNumber(String(stored));
  if (stored == null || !Number.isFinite(parsed))
    return { rate: IRS_LIMIT_GROWTH_RATE };
  const rate = Math.min(Math.max(parsed, 0), IRS_LIMIT_GROWTH_RATE_MAX);
  return rate === parsed ? { rate } : { rate, clampedFrom: parsed };
}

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
  /** The limits that hold at their stored value (a rate, or an amount or year fixed by law: the
   *  HSA catch-up); every other limit grows. The server passes the registry's (HELD_LIMIT_KEYS). */
  held: readonly string[];
};

const grows = (caps: IrsLimitYears, key: string) => !caps.held.includes(key);

/** The stored limits `year` reads (`storedYearFor`) and their growth at the rate from that year. */
function storedLimitsAndGrowth(
  caps: IrsLimitYears,
  year: number,
  rate: number,
) {
  const stored = storedYearFor(
    caps.earlierLimits ?? [],
    { year: caps.limitsYear, limits: caps.limits },
    (entry) => entry.year,
    year,
  );
  return {
    stored,
    growth: Math.pow(1 + rate, Math.max(0, year - stored.year)),
  };
}

/** One limit `year` reads, as yearIrsLimits grows it but unrounded; undefined when not stored. */
export function yearIrsLimit(
  caps: IrsLimitYears,
  key: string,
  year: number,
  limitGrowthRate: number,
): number | undefined {
  const { stored, growth } = storedLimitsAndGrowth(caps, year, limitGrowthRate);
  const value = stored.limits[key];
  if (value === undefined) return undefined;
  return grows(caps, key) ? value * growth : value;
}

/**
 * The IRS limits `year` reads: its stored year's (`storedYearFor`), each not `held` grown at
 * `limitGrowthRate` from that year, never backward. `year` is the stored year they come from.
 * The engine's caps (yearCapContext) and the pages' year-0 caps (capContributions) read this.
 */
export function yearIrsLimits(
  caps: IrsLimitYears,
  year: number,
  limitGrowthRate: number,
): { year: number; limits: Record<string, number> } {
  const { stored, growth } = storedLimitsAndGrowth(caps, year, limitGrowthRate);
  if (growth === 1) return stored;
  return {
    year: stored.year,
    limits: Object.fromEntries(
      Object.entries(stored.limits).map(([k, v]) => [
        k,
        grows(caps, k) ? roundToCents(v * growth) : v,
      ]),
    ),
  };
}
