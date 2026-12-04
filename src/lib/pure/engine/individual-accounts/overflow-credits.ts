/** Step 4 of a working year's contributions: each parent's overflow goes to
 *  its own brokerages, by spec priority, then to the joint ones. */
import type { ContributionSpec } from "../types/contribution-spec";
import type { IndividualAccountInput } from "../../accounts/account-balances.types";
import { roundToCents } from "../../../utils/math";
import {
  isOverflowTarget,
  PARENT_CATEGORY_VALUES,
  type ParentCategory,
} from "../../../config/account-types";
import type { IndKeyFn } from "@/lib/pure/accounts/account-part";
import {
  isPortfolioBrokerage,
  isRetirementBrokerage,
} from "@/lib/pure/accounts/brokerage-ramp";
import type { OverflowByParent } from "../overflow-by-parent";
import { specKeyOf } from "./ledger";
import { creditWhole } from "./part-weights";
import { placeWhole } from "@/lib/pure/accounts/place-whole";
import { creditSpecParts, onSpecParts, type SpecParts } from "./spec-accounts";

type Ledger = Record<"indAccounts", readonly IndividualAccountInput[]> &
  Record<"indKey", IndKeyFn> &
  Record<"indBalance", Map<string, number>> &
  Record<"indParentCat", Map<string, string>> &
  Record<"overflow", OverflowByParent> &
  Record<"contributionSpecs", readonly ContributionSpec[]> &
  Record<"specToAccount", Map<string, SpecParts>>;

/** Credits the year's overflow into `contributions`, the balances and
 *  `overflow`: each parent's part to that parent's brokerages. */
export function creditOverflow(
  ledger: Ledger,
  contributions: Map<string, number>,
  overflow: Map<string, number>,
): void {
  for (const parent of PARENT_CATEGORY_VALUES)
    creditParentOverflow(ledger, parent, contributions, overflow);
}

/** Each parent's brokerages. */
const IS_BROKERAGE_OF: Record<
  ParentCategory,
  (category: string, parentCategory: string | undefined) => boolean
> = { Retirement: isRetirementBrokerage, Portfolio: isPortfolioBrokerage };

/** One parent's overflow, credited as `creditOverflow` says. */
function creditParentOverflow(
  ledger: Ledger,
  parent: ParentCategory,
  contributions: Map<string, number>,
  overflow: Map<string, number>,
): void {
  if (ledger.overflow[parent] > 0) {
    // Overflow is its parent's money: that parent's brokerages only (specs
    // order and cap within them), a projected one included.
    const brokerageAccounts = ledger.indAccounts.filter((ia) =>
      IS_BROKERAGE_OF[parent](
        ia.category,
        ledger.indParentCat.get(ledger.indKey(ia)) ?? ia.parentCategory,
      ),
    );
    const brokerageKeys = new Set(
      brokerageAccounts.map((ia) => ledger.indKey(ia)),
    );
    const overflowSpecs = ledger.contributionSpecs
      .filter(
        (s) =>
          isOverflowTarget(s.category) &&
          ledger.specToAccount
            .get(specKeyOf(s))
            ?.some((k) => brokerageKeys.has(k)),
      )
      .sort((a, b) => a.allocationPriority - b.allocationPriority);

    let remaining = ledger.overflow[parent];
    for (const spec of overflowSpecs) {
      if (remaining <= 0) break;
      if (spec.targetAnnual == null || spec.targetAnnual <= 0) continue;
      const sk = specKeyOf(spec);
      const accountName = ledger.specToAccount.get(sk);
      if (!accountName) continue;
      const currentContribution = onSpecParts(contributions, accountName);
      const room = Math.max(0, spec.targetAnnual - currentContribution);
      const portion = roundToCents(Math.min(remaining, room));
      if (portion > 0) {
        creditSpecParts(ledger, accountName, portion, [
          contributions,
          ledger.indBalance,
          overflow,
        ]);
        remaining -= portion;
      }
    }
    if (remaining > 0) {
      const noTargetSpecs = overflowSpecs.filter((s) => s.targetAnnual == null);
      if (noTargetSpecs.length > 0) {
        const to = noTargetSpecs.map((s) =>
          ledger.specToAccount.get(specKeyOf(s))!,
        );
        const each = to.map(() => remaining / to.length);
        placeWhole(roundToCents(remaining), each).forEach((portion, i) =>
          creditSpecParts(ledger, to[i]!, portion, [
            contributions,
            ledger.indBalance,
            overflow,
          ]),
        );
        // Routed in full — the fallback below must not hand it out again.
        remaining = 0;
      } else {
        const lastSpec = overflowSpecs[overflowSpecs.length - 1];
        if (lastSpec) {
          const accountName = ledger.specToAccount.get(specKeyOf(lastSpec));
          if (accountName) {
            creditSpecParts(ledger, accountName, remaining, [
              contributions,
              ledger.indBalance,
              overflow,
            ]);
            remaining = 0;
          }
        }
      }
    }

    // Fallback: if remaining overflow wasn't routed (no matching specs),
    // distribute to joint/unowned brokerage accounts directly.
    if (remaining > 0) {
      const jointBrokerages = brokerageAccounts.filter(
        (ia) => ia.ownerPersonId == null,
      );
      const fallback =
        jointBrokerages.length > 0 ? jointBrokerages : brokerageAccounts;
      const keys = fallback.map(ledger.indKey);
      const each = keys.map(() => remaining / keys.length);
      creditWhole(keys, roundToCents(remaining), each, [
        contributions,
        ledger.indBalance,
        overflow,
      ]);
    }
  }
}
