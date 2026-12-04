import { roundToCents, sumBy } from "@/lib/utils/math";

/** An uncapped spread placed whole: each member its `raw` amount to the cent; then the cents left,
 *  over or under, move every member an equal whole-cent share (which can take one below $0), and the
 *  rest a cent each from the largest share down (the earlier on a tie). Capped draws keep their own rule. */
export function placeWhole(amount: number, raw: readonly number[]): number[] {
  const placed = raw.map((r) => roundToCents(r));
  const n = placed.length;
  if (n === 0) return placed;
  const left = Math.round((amount - sumBy(placed, (share) => share)) * 100);
  const each = Math.trunc(left / n);
  const rest = left - each * n;
  raw
    .map((_, i) => i)
    .sort((a, b) => raw[b]! - raw[a]! || a - b)
    .forEach((i, k) => {
      const cents = each + (k < Math.abs(rest) ? Math.sign(rest) : 0);
      placed[i] = roundToCents(placed[i]! + cents / 100);
    });
  return placed;
}
