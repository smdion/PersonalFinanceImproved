"use client";

/** The viewed Retirement Profile's Retirement budget, and its writes
 *  (`retirementProfiles.update`); each write recalculates the projection. */
import { trpc, type RouterOutputs } from "@/lib/trpc";

type Patch = {
  retirementBudgetProfileId?: number | null;
  retirementBudgetColumn?: number | null;
  retirementBudgetAmount?: number | null;
};

/** `metadata` is the viewed profile's projection metadata: its typed amount
 *  is the server's one read of the stored amount. */
export function useRetirementBudget(
  metadata: RouterOutputs["projection"]["getProjectionMetadata"] | undefined,
  onSaved: () => void,
) {
  const utils = trpc.useUtils();
  const update = trpc.retirement.retirementProfiles.update.useMutation({
    onSuccess: () => {
      utils.retirement.invalidate();
      utils.projection.invalidate();
      onSaved();
    },
  });
  const viewed = metadata && "settings" in metadata ? metadata : undefined;
  const save = (patch: Patch) => {
    const id = viewed?.settings.profileId;
    if (id != null) update.mutate({ id, ...patch });
  };
  const typed = viewed?.decumulationExpenseOverride ?? null;
  return {
    /** The typed yearly amount as whole-dollar digits (the editor's form),
     *  or null for none or one that can't be read (the projection notes it). */
    amount: typed === null ? null : String(Math.round(typed)),
    setAmount: (value: string | null) =>
      save({ retirementBudgetAmount: value === null ? null : Number(value) }),
    setProfileId: (id: number | null) =>
      save({ retirementBudgetProfileId: id }),
    setColumn: (column: number | null) =>
      save({ retirementBudgetColumn: column }),
  };
}
