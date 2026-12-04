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
import type {
  ConversionTaken,
  PenalizedDraw,
} from "@/lib/pure/accounts/account-balances.types";
import {
  conversionsInClockTaken,
  proRataBasisShare,
  recapturedConversions,
} from "@/lib/pure/accounts/roth-basis-tracking";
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

/** What a draw bears the additional tax on, with the in-clock conversions it takes. In the
 *  year 59½ falls, the year's draws are spread over its months: the draw is priced as
 *  before 59½ and charged that share. Absent when no dollar is penalized. */
export function penalizedDraw(
  account: AccountEligibility,
  withdrawn: number,
): PenalizedDraw | undefined {
  const before = account.beforeAge59Half;
  if (!before) return penalizedPart(account, withdrawn);
  const balance = account.penaltyFreeAmount + account.penaltyExposedAmount;
  const part = penalizedPart(
    {
      ...account,
      penaltyFreeAmount: before.penaltyFreeAmount,
      penaltyExposedAmount: roundToCents(balance - before.penaltyFreeAmount),
    },
    withdrawn,
  );
  if (!part) return undefined;
  const amount = roundToCents(part.amount * before.share);
  if (amount <= 0) return undefined;
  const conversions = part.conversions.map((layer) => ({
    year: layer.year,
    taken: roundToCents(layer.taken * before.share),
  }));
  return { amount, conversions };
}

/** What a draw past the penalty-free amount bears the additional tax on: a pro_rata Roth's
 *  income part (IRC § 72(t)(1)) plus its recaptured in-clock conversions, else all of it;
 *  with the in-clock conversions it takes. Absent when no dollar is penalized. */
function penalizedPart(
  account: AccountEligibility,
  withdrawn: number,
): PenalizedDraw | undefined {
  const { category, taxType } = account;
  const drawn = Math.max(0, withdrawn - account.penaltyFreeAmount);
  const rothBasis = isTaxFreeBucket(taxType) ? account.rothBasis : undefined;
  let amount = drawn;
  let conversions: ConversionTaken[] = [];
  if (rothBasis && drawn > 0) {
    if (getAccountTypeConfig(category).rothOrderingRules === "pro_rata") {
      const balance = account.penaltyFreeAmount + account.penaltyExposedAmount;
      // The basis share as its draws are taxed (`drawFromBasis`); Notice 2010-84 Q&A-13.
      const basisPortion =
        drawn * proRataBasisShare(rothBasis.remaining, balance);
      amount =
        drawn -
        basisPortion +
        recapturedConversions(basisPortion, rothBasis.byClock);
      conversions = conversionsInClockTaken(basisPortion, rothBasis.byClock);
    } else {
      // Walks the whole draw: it agrees with `drawn` since the free amount stops at the first in-clock layer.
      conversions = conversionsInClockTaken(withdrawn, rothBasis.byClock);
    }
  }
  const penalized = roundToCents(amount);
  return penalized > 0 ? { amount: penalized, conversions } : undefined;
}

/**
 * Per account: `penalizedDraw`'s amount, priced. The router excludes penalty-exposed money by
 * default, so it is 0 outside the year 59½ falls and accounts that allow penalized draws.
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
    const penalized = penalizedDraw(accountExposure, withdrawn)?.amount;
    if (penalized == null) continue;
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
