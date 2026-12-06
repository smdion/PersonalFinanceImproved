/** The stored tax multiplier's reader, kept apart from the engine so a page can import it. */
import { toNumber } from "@/lib/utils/numbers";
import { MAX_TAX_MULTIPLIER } from "@/lib/constants";

export type Decimal = string | null | undefined;

/** The stored tax multiplier as the projection reads it: held to 0 through MAX_TAX_MULTIPLIER, with a
 *  note naming a stored value outside. A save refuses one; an older or restored row can hold it. */
export function readTaxMultiplier(stored: Decimal): {
  multiplier: number;
  notes: string[];
} {
  const value = toNumber(stored);
  const multiplier = Math.min(Math.max(value, 0), MAX_TAX_MULTIPLIER);
  if (multiplier === value) return { multiplier, notes: [] };
  return {
    multiplier,
    notes: [
      `The saved tax multiplier (${value}×) is outside 0–${MAX_TAX_MULTIPLIER}×, read as ${multiplier}×. Set it again in the retirement profile's Taxes section.`,
    ],
  };
}
