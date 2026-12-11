import type { PushPreviewItem } from "@/components/ui/push-preview-modal";

/** A linked fund's goal target in the budget app's last sync, for a push preview. A category
 *  with no goal has a target of none; one the sync doesn't list (gone, or never synced) is
 *  flagged, never read as $0. */
export function syncedGoalTarget(
  synced: { goalTarget: number | null } | undefined,
): Pick<PushPreviewItem, "currentYnab" | "currentReason"> {
  if (!synced) return { currentYnab: 0, currentReason: "notListed" };
  return { currentYnab: synced.goalTarget ?? 0 };
}

/** Whether a push writes a fund's monthly target, as pushContributionsToApi decides: an amount
 *  to set, a target to clear, or a target the last sync doesn't list. */
export function writesMonthlyTarget(
  amount: number,
  current: ReturnType<typeof syncedGoalTarget>,
): boolean {
  return (
    amount > 0 || current.currentReason !== undefined || current.currentYnab > 0
  );
}
