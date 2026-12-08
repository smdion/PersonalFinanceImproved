/**
 * Format a decimal as a percentage string (e.g., 0.2189 → "21.89%").
 */
export function formatPercent(value: number, decimals = 0): string {
  return `${(value * 100).toFixed(decimals)}%`;
}

/** A success rate in whole percent points, rounded down, so a rate below the bar never prints as it. */
export function successPercentPoints(rate: number): number {
  return Math.floor(rate * 100 + 1e-9);
}

/** A share in percent points to `decimals` places, half up. The nudge rounds a product a
 *  float step under .5 up, as written: 0.145 × 100 is 14.499999999999998, read as 15. */
export function roundedPercentPoints(value: number, decimals: number): number {
  const scale = 100 * 10 ** decimals;
  return Math.round(value * scale + Number.EPSILON * scale) / 10 ** decimals;
}

/** A success rate as a whole percent (`successPercentPoints`). */
export function formatSuccessPercent(rate: number): string {
  return formatPercent(successPercentPoints(rate) / 100, 0);
}
