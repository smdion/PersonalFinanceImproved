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
  return `${money(waiting.amount)} converted in the last five years, the first frees in ${waiting.freeFromYear}`;
}

/** Why a Roth draw's growth is taxed or penalized: the engine does either
 *  only before 59½. */
const UNDER_59_HALF = "(under 59½)";

/** A Roth row's draw this year, in `money`'s dollars: its basis and growth,
 *  the growth flagged taxable when the engine counts it as income;
 *  `uncertain` marks an estimated basis. */
export function describeRothDraw(
  drawn: { basis: number; growth: number; taxableGrowth: number },
  uncertain: boolean,
  money: (amount: number) => string,
): string {
  const flag = uncertain ? " (est.)" : "";
  const basis = `basis ${money(drawn.basis)}`;
  if (drawn.growth <= 0.01) return `${basis} drawn${flag}`;
  const tax =
    drawn.taxableGrowth > 0.01 ? `, growth taxable ${UNDER_59_HALF}` : "";
  return `${basis} + growth ${money(drawn.growth)} drawn${tax}${flag}`;
}

/** A draw's penalized dollars and, as their own clause, the conversions in
 *  their five-year clocks it took, oldest first. */
export function describePenalizedDraw(
  penalized: {
    amount: number;
    conversions: readonly { year: number; taken: number }[];
  },
  money: (amount: number) => string,
): string[] {
  const clauses = [`${money(penalized.amount)} penalized ${UNDER_59_HALF}`];
  if (penalized.conversions.length > 0) {
    const taken = penalized.conversions
      .map((layer) => `${money(layer.taken)} (${layer.year})`)
      .join(", ");
    clauses.push(`drawn within five years of conversion: ${taken}`);
  }
  return clauses;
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
    case "age_59_half_this_year":
      return `Eligible from age 59½ this year — ${reason.monthsCharged} of 12 months' draws penalized, through the month of 59½`;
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

/** The note on a Roth part holding money with no basis entered: its basis counts as $0. */
export function missingRothBasisNote(name: string): string {
  return `${name} has no Roth basis entered, so its basis counts as $0 and early draws from it count as taxed, penalized earnings. Enter its basis on the Tax Buckets page.`;
}
