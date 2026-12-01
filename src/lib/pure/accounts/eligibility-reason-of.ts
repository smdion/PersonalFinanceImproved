/** Why an owned account's dollars are or aren't penalty-free this year
 *  (`EligibilityReason`), from the facts `computeWithdrawalEligibility` found. */
import type { EarlyAccessRule } from "@/lib/config/account-types.types";
import type { EligibilityReason } from "@/lib/config/eligibility-reason";
import {
  HALF_CENT,
  PENALTY_FREE_AGE,
  ROTH_CONVERSION_SEASONING_YEARS,
} from "@/lib/constants";
import {
  conversionBasisOf,
  basisByClockOf,
} from "@/lib/pure/accounts/early-access";
import type { RothBasisState } from "@/lib/pure/accounts/roth-basis-tracking";
import type { RuleOf55Status } from "@/lib/pure/accounts/account-balances.types";
import { assertNever } from "@/lib/utils/assert-never";
import { roundToCents } from "@/lib/utils/math";

/** What an owned account's reason reads: its rule and age, this year's Rule
 *  of 55 result and its tracked Roth basis. */
export type OwnedFacts = {
  rule: EarlyAccessRule;
  isRoth: boolean;
  currentAge: number;
  ruleOf55: RuleOf55Status | null;
  ruleOf55ForceIneligible?: boolean;
  balance: number;
  basis: RothBasisState | undefined;
  year: number;
};

/** The year's partition of the balance, and whether every dollar is exposed. */
type Partition = {
  penaltyFreeAmount: number;
  penaltyExposedAmount: number;
  locked: boolean;
};

/** A Roth IRA's reason before 59½: `basis` is what the slices free (the
 *  penalty-free prefix); conversions in their clocks wait apart from growth. */
function rothIraReason(
  facts: OwnedFacts,
  partition: Partition,
): EligibilityReason {
  const { penaltyFreeAmount: basis, penaltyExposedAmount: exposed } = partition;
  const layers = facts.basis
    ? basisByClockOf(facts.basis, facts.year).layers.filter(
        (layer) => !layer.seasoned,
      )
    : [];
  const amount = roundToCents(
    Math.min(exposed, conversionBasisOf({ conversionLayers: layers })),
  );
  const oldest = layers[0]?.year;
  const waiting =
    amount > 0
      ? {
          conversionWaiting: {
            amount,
            freeFromYear:
              oldest != null ? oldest + ROTH_CONVERSION_SEASONING_YEARS : null,
          },
        }
      : {};
  if (partition.locked) return { kind: "no_basis", ...waiting };
  if (exposed <= HALF_CENT) return { kind: "basis_remaining", basis };
  const growthLocked = roundToCents(exposed - amount);
  return { kind: "basis_partial", basis, growthLocked, ...waiting };
}

/** Why an owned account's dollars are or aren't penalty-free. A reason that
 *  reads the lock has none for an account holding under half a cent. */
export function ownedReason(
  facts: OwnedFacts,
  partition: Partition,
): EligibilityReason | undefined {
  const { rule, currentAge, balance } = facts;
  const dust = balance !== 0 && Math.abs(balance) < HALF_CENT;
  const ageReached = currentAge >= PENALTY_FREE_AGE;
  switch (rule) {
    case "ira_59_half":
      if (ageReached) return { kind: "age_reached", gate: "age_59_half" };
      if (!facts.isRoth)
        return { kind: "locked", gate: "age_59_half", currentAge };
      return dust ? undefined : rothIraReason(facts, partition);
    case "employer_plan":
      if (facts.ruleOf55?.eligible)
        return facts.ruleOf55.separationYear != null
          ? {
              kind: "rule_of_55",
              separationYear: facts.ruleOf55.separationYear,
            }
          : { kind: "rule_of_55" };
      if (ageReached) return { kind: "age_reached", gate: "age_59_half" };
      return facts.ruleOf55ForceIneligible
        ? { kind: "locked", gate: "rule_of_55_unavailable", currentAge }
        : { kind: "locked", gate: "rule_of_55_or_age", currentAge };
    case "hsa_non_medical":
      if (dust) return undefined;
      return partition.locked
        ? { kind: "locked", gate: "hsa_age_65", currentAge }
        : { kind: "age_reached", gate: "hsa_age_65" };
    case "none":
      // No age or employer gate (brokerage): the whole balance stays penalty-free.
      return { kind: "always_available" };
    default:
      return assertNever(rule);
  }
}
