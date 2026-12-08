"use client";

/**
 * The budget page's push and pull previews: the server's sync plan
 * (budget.computeSyncPlan), the one the write carries out, fetched fresh on
 * each click. The modal opens at once and shows the plan when it arrives.
 */
import { useRef, useState } from "react";
import { trpc, type RouterOutputs } from "@/lib/trpc";
import { toast } from "@/lib/hooks/use-toast";
import { friendlyMutationError } from "@/lib/utils/mutation-error";
import type { PushPreviewItem } from "@/components/ui/push-preview-modal";

type SyncPlan = RouterOutputs["budget"]["computeSyncPlan"];
type Direction = SyncPlan["direction"];

/** The modal's rows for a plan. A value the plan has none for is named by
 *  its reason, never shown; its number is not read. */
export function syncPreviewItems(plan: SyncPlan): PushPreviewItem[] {
  const field = "Goal Target";
  if (plan.direction === "pull")
    return plan.entries.map(
      ({ name, goalTarget, current }): PushPreviewItem => {
        const row = { name, field, currentYnab: 0, newValue: goalTarget };
        if (current === null) return { ...row, skipReason: "missing" };
        if (current.reason !== null)
          return { ...row, currentReason: current.reason };
        return { ...row, currentYnab: current.amount };
      },
    );
  return plan.entries.map(
    ({ name, current, amount, skip }): PushPreviewItem => {
      const row = { name, field, currentYnab: current ?? 0, newValue: 0 };
      if (amount === null) return { ...row, skipReason: skip };
      if (current === null)
        return { ...row, newValue: amount, currentReason: "missing" };
      return { ...row, newValue: amount };
    },
  );
}

export function useBudgetSyncPreview() {
  const utils = trpc.useUtils();
  const [open, setOpen] = useState<{
    direction: Direction;
    plan: SyncPlan | null;
  } | null>(null);
  // Each click's request; an answer to an older one is dropped.
  const request = useRef(0);

  const show = (direction: Direction) => {
    const id = ++request.current;
    setOpen({ direction, plan: null });
    utils.budget.computeSyncPlan.fetch({ direction }, { staleTime: 0 }).then(
      (plan) => {
        if (request.current === id) setOpen({ direction, plan });
      },
      (error: unknown) => {
        if (request.current !== id) return;
        setOpen(null);
        const message = friendlyMutationError(error);
        if (message) toast.error(message);
      },
    );
  };
  const close = () => {
    request.current++;
    setOpen(null);
  };

  return { open, show, close };
}
