/** A decumulation year's Portfolio specs that continue into retirement, reported only. */
import { roundToCents } from "../../../utils/math";
import {
  isRetirementMoney,
  isRetirementParent,
} from "../../../config/account-types";
import {
  asConfigured,
  partOverLimit,
  specLimitGrowth,
} from "../contribution-projection";
import { overflowByParent, overflowTotal } from "../overflow-by-parent";
import { creditOverflow } from "../individual-accounts/overflow-credits";
import { specKeyOf } from "../individual-accounts/ledger";
import { creditSpecParts } from "../individual-accounts/spec-accounts";
import type { ProjectionContext, ProjectionLoopState } from "./types";

/**
 * Each continuing Portfolio spec's capped money to its own parts, and its money over the limits
 * to the Portfolio brokerages, as a working year's overflow is credited, into
 * `reported`: on scratch balances, never added to balances. Returns the total reported.
 */
export function decumulationSpecContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  lgf: number,
  reported: Map<string, number>,
): number {
  const specs = (state.contributionSpecs ?? []).filter(
    (s) =>
      !isRetirementMoney(s.parentCategory) &&
      s.retirementBehavior === "continues_after_retirement" &&
      s.method !== "percent_of_salary",
  );
  let total = 0;
  const held = specs.map((s) =>
    roundToCents(s.baseAnnual * specLimitGrowth(s, lgf)),
  );
  for (const [i, spec] of specs.entries()) {
    const amount = held[i]!;
    if (amount <= 0) continue;
    total += amount;
    // The spec's parts, as accumulation pays them.
    const parts = state.specToAccount.get(specKeyOf(spec));
    if (parts) creditSpecParts({ ...ctx, ...state }, parts, amount, [reported]);
  }
  // Reported whole, as the capped money is: no part year here.
  const over = partOverLimit(
    specs.map(() => ({})),
    { year: 0, proRate: 1 },
    specs.map((s) => asConfigured(s).baseAnnual * specLimitGrowth(s, lgf)),
    held,
  );
  const overflow = overflowByParent((parent) =>
    isRetirementParent(parent) ? 0 : over.reduce((sum, o) => sum + o, 0),
  );
  if (overflowTotal(overflow) <= 0) return total;
  const ledger = {
    ...ctx,
    ...state,
    contributionSpecs: state.contributionSpecs ?? [],
    overflow,
    indBalance: new Map(state.indBalance),
  };
  creditOverflow(ledger, reported, new Map());
  return total + overflowTotal(overflow);
}
