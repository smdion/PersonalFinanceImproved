/**
 * A dollar amount as en-US currency text ("$184,500.00"), unmasked. The
 * engine's wording reads this, not format.ts, whose edits change no engine hash.
 */
export function formatUsd(value: number, decimals: 0 | 2 = 2): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}
