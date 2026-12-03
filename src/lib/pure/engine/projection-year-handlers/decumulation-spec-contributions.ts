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
 * At the year's `share`, each continuing Portfolio spec's capped money to its parts (`specs`), and
 * its money over the limits to the Portfolio brokerages as a working year's overflow (`overflow`):
 * on scratch balances, never added to balances. `total` is all of it.
 */
export function decumulationSpecContributions(
  ctx: ProjectionContext,
  state: ProjectionLoopState,
  year: { lgf: number; share: number },
) {
  const { lgf, share } = year;
  const byKind = {
    specs: new Map<string, number>(),
    overflow: new Map<string, number>(),
  };
  const specs = (state.contributionSpecs ?? []).filter(
    (s) =>
      !isRetirementMoney(s.parentCategory) &&
      s.retirementBehavior === "continues_after_retirement" &&
      s.method !== "percent_of_salary",
  );
  let total = 0;
  const held = specs.map((s) =>
    roundToCents(s.baseAnnual * specLimitGrowth(s, lgf) * share),
  );
  for (const [i, spec] of specs.entries()) {
    const amount = held[i]!;
    if (amount <= 0) continue;
    total += amount;
    // The spec's parts, as accumulation pays them.
    const parts = state.specToAccount.get(specKeyOf(spec));
    if (parts)
      creditSpecParts({ ...ctx, ...state }, parts, amount, [byKind.specs]);
  }
  // At the capped money's share: no part year here.
  const over = partOverLimit(
    specs.map(() => ({})),
    { year: 0, proRate: 1 },
    specs.map(
      (s) => asConfigured(s).baseAnnual * specLimitGrowth(s, lgf) * share,
    ),
    held,
  );
  const overflow = overflowByParent((parent) =>
    isRetirementParent(parent) ? 0 : over.reduce((sum, o) => sum + o, 0),
  );
  if (overflowTotal(overflow) <= 0) return { total, byKind };
  const ledger = {
    ...ctx,
    ...state,
    contributionSpecs: state.contributionSpecs ?? [],
    overflow,
    indBalance: new Map(state.indBalance),
  };
  creditOverflow(ledger, byKind.overflow, new Map());
  return { total: total + overflowTotal(overflow), byKind };
}
