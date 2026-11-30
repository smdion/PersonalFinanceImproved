import { safeDivide } from "@/lib/utils/math";

/** The share of a row's configured money its contribution caps keep (1 when it has none). */
export function keptShare(row: {
  annual: number;
  cappedAnnual: number;
}): number {
  return safeDivide(row.cappedAnnual, row.annual, 1);
}
