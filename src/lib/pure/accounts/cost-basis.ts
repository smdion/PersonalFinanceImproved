/**
 * Suggested cost basis for a taxable account: shares × reported average cost. A $1-priced
 * holding with no cost counts at value; any other leaves the suggestion incomplete.
 */
import { roundToCents, safeDivide } from "@/lib/utils/math";

/** Price within this of $1 counts as a stable-value (money market) holding. */
const STABLE_PRICE_TOLERANCE = 0.005;

export type CostHolding = {
  shares: number;
  avgCostPerShare: number | null;
  /** Its value as valueHoldings sets it; null when it has no price and no reported value. */
  value: number | null;
};

export function suggestCostBasis(holdings: readonly CostHolding[]): {
  suggested: number;
  /** Value of holdings with no known cost (0 when complete). */
  unknownValue: number;
  /** Holdings with no known cost and no value: both are absent. */
  unvalued: number;
  complete: boolean;
} | null {
  if (holdings.length === 0) return null;
  let suggested = 0;
  let unknownValue = 0;
  let unvalued = 0;
  let known = 0;
  for (const h of holdings) {
    if (h.avgCostPerShare !== null) {
      suggested += h.shares * h.avgCostPerShare;
      known++;
      continue;
    }
    const value = h.value;
    if (value === null) {
      unvalued++;
      continue;
    }
    const price = safeDivide(value, h.shares, 0);
    if (h.shares > 0 && Math.abs(price - 1) <= STABLE_PRICE_TOLERANCE) {
      suggested += value;
      known++;
    } else unknownValue += value;
  }
  if (known === 0) return null;
  return {
    suggested: roundToCents(suggested),
    unknownValue: roundToCents(unknownValue),
    unvalued,
    complete: unknownValue === 0 && unvalued === 0,
  };
}
