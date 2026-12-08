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

/** A success rate as a whole percent (`successPercentPoints`). */
export function formatSuccessPercent(rate: number): string {
  return formatPercent(successPercentPoints(rate) / 100, 0);
}
