// Words for withdrawal eligibility (EligibilityReason, lib/pure/accounts).
import type {
  ConversionWaiting,
  EligibilityReason,
  EligibilityLockedGate,
} from "@/lib/config/eligibility-reason";

/** What a locked account waits for, by gate. */
const LOCKED_UNTIL: Record<EligibilityLockedGate, string> = {
  age_59_half: "Locked until age 59½",
  rule_of_55_or_age: "Locked until Rule of 55 or age 59½",
  rule_of_55_unavailable:
    "Locked until age 59½ — Rule of 55 marked unavailable for forecasting",
  hsa_age_65:
    "Locked through the year of age 65 — non-medical withdrawal penalty",
};

/** How conversions in their clocks wait, in `money`'s dollars. */
function describeWaiting(
  waiting: ConversionWaiting,
  money: (amount: number) => string,
): string {
  return waiting.freeFromYear != null
    ? `${money(waiting.amount)} converted in the last five years, the first frees in ${waiting.freeFromYear}`
    : `${money(waiting.amount)} converted with no year on record, locked until 59½`;
}

/** The words for an account's withdrawal eligibility this year, its dollars
 *  written by `money` (the caller's nominal or real dollars). */
export function describeEligibility(
  reason: EligibilityReason,
  money: (amount: number) => string,
): string {
  switch (reason.kind) {
    case "no_owner":
      return "No individual eligibility rule (joint account)";
    case "always_available":
      return "Always accessible — no age or employer restriction";
    case "age_reached":
      return reason.gate === "hsa_age_65"
        ? "Eligible — past the year of age 65"
        : "Eligible — age 59½ or older";
    case "rule_of_55":
      return reason.separationYear != null
        ? `Eligible — Rule of 55 met (separated ${reason.separationYear})`
        : "Eligible — Rule of 55 met";
    case "basis_remaining":
      return `Eligible — ${money(reason.basis)} basis remaining, always penalty-free`;
    case "basis_partial": {
      const waiting = reason.conversionWaiting;
      const growth = `${money(reason.growthLocked)} growth locked until 59½`;
      const locked = !waiting
        ? growth
        : reason.growthLocked > 0
          ? `${growth}; ${describeWaiting(waiting, money)}`
          : describeWaiting(waiting, money);
      return `Partially eligible — ${money(reason.basis)} basis penalty-free, ${locked}`;
    }
    case "no_basis":
      return reason.conversionWaiting
        ? `Locked — no penalty-free basis; ${describeWaiting(reason.conversionWaiting, money)}`
        : "Locked until age 59½ — no basis remaining";
    case "locked":
      return `${LOCKED_UNTIL[reason.gate]} (currently ${reason.currentAge})`;
  }
}
