/** What an account part, or a slice of parts, saved itself this year. */
import type { IndividualAccountYearBalance } from "@/lib/pure/accounts/account-balances.types";

/** Its contribution less the brokerage ramp, which the engine credits beside
 *  the slot, not in it. Only the overflow target's parts state a ramp; no
 *  ramp field means none. Works for a row and for a slice total. */
export function ownSaving(
  part: Pick<IndividualAccountYearBalance, "contribution" | "rampContribution">,
): number {
  return part.contribution - (part.rampContribution ?? 0);
}
