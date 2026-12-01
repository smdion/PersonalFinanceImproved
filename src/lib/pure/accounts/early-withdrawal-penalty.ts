/**
 * Early-withdrawal penalty cost: prices the dollars drawn beyond each
 * account's penalty-free amount in the eligibility record, at 10% (IRC
 * §72(t)) or the type's non-medical penalty (HSA's 20%, IRC §223(f)(4)).
 */
import type {
  AccountEligibility,
  EligibilityRecord,
} from "@/lib/pure/accounts/eligibility";
import type { EligibilityReason } from "@/lib/config/eligibility-reason";
import {
  getAccountTypeConfig,
  isTaxFreeBucket,
  nonMedicalPenaltyRate,
} from "@/lib/config/account-types";
import { recapturedConversions } from "@/lib/pure/accounts/early-access";
import { proRataBasisShare } from "@/lib/pure/accounts/roth-basis-tracking";
import { EARLY_WITHDRAWAL_PENALTY_RATE } from "@/lib/constants";
import { roundToCents } from "@/lib/utils/math";

type EarlyWithdrawalPenalty = {
  /** Sum of every account's penalty cost this year. */
  penaltyCost: number;
  /** Sum of every account's penalized (penalty-exposed and actually
   *  withdrawn) dollars this year. */
  penalizedAmount: number;
  byKey: Map<
    string,
    { penalizedAmount: number; penaltyCost: number; reason?: EligibilityReason }
  >;
};

/** The dollars of a penalized draw the additional tax is on: the part included in income
 *  (IRC § 72(t)(1)) and, for a pro_rata Roth, the part of its basis portion recaptured
 *  from conversions in their clocks; all of it for every other account or an unknown basis. */
function penaltyBase(account: AccountEligibility, drawn: number): number {
  const { category, taxType, rothBasis } = account;
  if (getAccountTypeConfig(category).rothOrderingRules !== "pro_rata")
    return drawn;
  if (!isTaxFreeBucket(taxType) || !rothBasis) return drawn;
  const balance = account.penaltyFreeAmount + account.penaltyExposedAmount;
  // The basis share as its draws are taxed (`drawFromBasis`); Notice 2010-84 Q&A-13.
  const basisPortion = drawn * proRataBasisShare(rothBasis.remaining, balance);
  return (
    drawn -
    basisPortion +
    recapturedConversions(basisPortion, rothBasis.byClock)
  );
}

/**
 * Per account: `penalized = penaltyBase(max(0, withdrawn − penaltyFreeAmount))`. Normally
 * 0, since the router excludes penalty-exposed money by default; this only prices what was drawn.
 */
export function computeEarlyWithdrawalPenalty(input: {
  exposure: EligibilityRecord;
  withdrawnByKey: Map<string, number>;
}): EarlyWithdrawalPenalty {
  const { exposure, withdrawnByKey } = input;
  const byKey: EarlyWithdrawalPenalty["byKey"] = new Map();
  let penaltyCost = 0;
  let penalizedAmount = 0;

  for (const [key, accountExposure] of exposure.byKey) {
    const withdrawn = withdrawnByKey.get(key) ?? 0;
    if (withdrawn <= 0) continue;
    const penalized = roundToCents(
      penaltyBase(
        accountExposure,
        Math.max(0, withdrawn - accountExposure.penaltyFreeAmount),
      ),
    );
    if (penalized <= 0) continue;
    const rate =
      nonMedicalPenaltyRate(accountExposure.category) ??
      EARLY_WITHDRAWAL_PENALTY_RATE;
    const cost = roundToCents(penalized * rate);
    byKey.set(key, {
      penalizedAmount: penalized,
      penaltyCost: cost,
      ...(accountExposure.reason ? { reason: accountExposure.reason } : {}),
    });
    penalizedAmount += penalized;
    penaltyCost += cost;
  }

  return {
    penaltyCost: roundToCents(penaltyCost),
    penalizedAmount: roundToCents(penalizedAmount),
    byKey,
  };
}
