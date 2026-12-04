/**
 * IRS-limit recommendations mapped from the cap verdicts the contribution summary carries.
 * Over a limit is an error (excess deferrals must be refunded) ranked first; a missing owner
 * or HSA coverage type comes soon.
 */
import { getLimitGroup } from "@/lib/config/account-types";
import type { Recommendation } from "@/lib/pure/advice/recommendations";

type CapIssueSource = {
  /** null for the household's joint accounts. */
  personId: number | null;
  personName: string | null;
  accountTypes: readonly {
    accountType: string;
    categoryKey: string;
    overBy: number;
    capMessages: readonly string[];
  }[];
};

/** One item per person per limit group per tax year (a 401(k) and a 403(b)
 *  share one), keyed by ids — a rename never brings it back. */
export function recommendationsFromCaps(
  sources: readonly CapIssueSource[],
  taxYear: number,
): Recommendation[] {
  return sources.flatMap((s) => {
    const byGroup = new Map<string, (typeof s.accountTypes)[number][]>();
    // A person's groups of one type key (one per parent) carry the type's
    // cap facts, so each key counts once; a joint row carries its own.
    const typeKeys = new Set<string>();
    for (const t of s.accountTypes) {
      if (t.capMessages.length === 0) continue;
      if (s.personId !== null && typeKeys.has(t.categoryKey)) continue;
      typeKeys.add(t.categoryKey);
      const g = getLimitGroup(t.categoryKey) ?? t.categoryKey;
      byGroup.set(g, [...(byGroup.get(g) ?? []), t]);
    }
    return [...byGroup].map(([group, types]): Recommendation => {
      const who = s.personName ? `${s.personName}: ` : "";
      const whose = s.personName ? `${s.personName}'s ` : "";
      const label = types.map((t) => t.accountType).join(" + ");
      const over = types.some((t) => t.overBy > 0);
      return {
        id: `irsCap:${s.personId ?? "joint"}:${group}:${taxYear}`,
        area: "paycheck",
        urgency: over ? "now" : "soon",
        title: over
          ? `${who}${label} contributions over the IRS limit`
          : `${who}${label} needs a detail to size its IRS limit`,
        // capMessage's "it" is the contribution — name whose and which.
        action: types
          .flatMap((t) =>
            t.capMessages.map((m) => `${whose}${t.accountType}: ${m}`),
          )
          .join(" "),
        context: over
          ? "Ledgr counts the capped amount everywhere until the contribution is changed — money over the limit is taxed and must be refunded."
          : "Until then Ledgr sizes the limit conservatively.",
        impact: null,
        focus: { topic: "contributionElections" },
        source: "ledgr",
        ...(over ? { snoozeOnly: true } : {}),
      };
    });
  });
}
