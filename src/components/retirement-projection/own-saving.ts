/** What an account part, or a slice of parts, saved itself or took in
 *  this year. */
import type { IndividualAccountYearBalance } from "@/lib/pure/accounts/account-balances.types";

/** Its contribution less the brokerage ramp, which the engine credits beside
 *  the slot, not in it. Only the overflow target's parts state a ramp; no
 *  ramp field means none. Works for a row and for a slice total. */
export function ownSaving(
  part: Pick<IndividualAccountYearBalance, "contribution" | "rampContribution">,
): number {
  return part.contribution - (part.rampContribution ?? 0);
}

/** All it took in: its contribution (own saving, overflow and the ramp) and
 *  its match. Works for a row and for a slice total. */
export function partMoneyIn(
  part: Pick<IndividualAccountYearBalance, "contribution" | "employerMatch">,
): number {
  return part.contribution + part.employerMatch;
}
