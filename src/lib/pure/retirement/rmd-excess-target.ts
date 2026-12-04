/**
 * Where reinvested RMD and Social Security money goes, under either RMD setting: the chosen Retirement
 * brokerage, else every one by balance, never Portfolio; with none, the engine's projection-only one.
 * An entry's parent is the snapshot loader's (the performance account's first).
 */
import {
  isRetirementParent,
  tracksCostBasis,
} from "@/lib/config/account-types";
import { isRetirementBrokerage } from "@/lib/pure/accounts/brokerage-ramp";

type RmdTargetPerfAccount = {
  id: number;
  isActive: boolean;
  accountType: string;
  parentCategory: string;
};

type RmdTargetEntry = {
  category: string;
  parentCategory?: string;
  performanceAccountIds?: number[];
};

type RmdExcessTargetResolution = {
  /** The chosen account's performance id, when it still qualifies. */
  targetPerformanceAccountId: number | null;
  /** Shown with the projection when a choice couldn't be honoured. */
  warning: string | null;
};

export function resolveRmdExcessTarget(input: {
  targetPerformanceAccountId: number | null;
  /** The engine's individual accounts (breakdown entries). */
  entries: readonly RmdTargetEntry[];
  perfAccounts: readonly RmdTargetPerfAccount[];
}): RmdExcessTargetResolution {
  const { targetPerformanceAccountId: id, entries } = input;
  const perfById = new Map(input.perfAccounts.map((p) => [p.id, p]));
  const retirementBrokerages = entries.filter((e) =>
    isRetirementBrokerage(e.category, e.parentCategory),
  );
  if (id == null) return { targetPerformanceAccountId: null, warning: null };
  // The performance account is canonical for the parent category.
  const perf = perfById.get(id);
  const qualifies =
    perf != null &&
    perf.isActive &&
    tracksCostBasis(perf.accountType) &&
    isRetirementParent(perf.parentCategory) &&
    retirementBrokerages.some((e) => e.performanceAccountIds?.includes(id));
  return qualifies
    ? { targetPerformanceAccountId: id, warning: null }
    : {
        targetPerformanceAccountId: null,
        // With no Retirement brokerage the engine projects one.
        warning:
          retirementBrokerages.length === 0
            ? "The account picked for unspent required withdrawals is no longer a Retirement brokerage — reinvesting them in a projected retirement brokerage instead."
            : "The account picked for unspent required withdrawals is no longer a Retirement brokerage — spreading them across your Retirement brokerages instead.",
      };
}
