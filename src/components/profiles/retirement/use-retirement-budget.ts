"use client";

/** The viewed Retirement Profile's Retirement budget, and its writes
 *  (`retirementProfiles.update`); each write recalculates the projection. */
import { trpc } from "@/lib/trpc";
import { storedAmount } from "@/lib/utils/stored-integer";

type Patch = {
  retirementBudgetProfileId?: number | null;
  retirementBudgetColumn?: number | null;
  retirementBudgetAmount?: number | null;
};

export function useRetirementBudget(
  profileId: number | null | undefined,
  onSaved: () => void,
) {
  const utils = trpc.useUtils();
  const profiles = trpc.retirement.retirementProfiles.list.useQuery();
  const update = trpc.retirement.retirementProfiles.update.useMutation({
    onSuccess: () => {
      utils.retirement.invalidate();
      utils.projection.invalidate();
      onSaved();
    },
  });
  const save = (patch: Patch) => {
    if (profileId != null) update.mutate({ id: profileId, ...patch });
  };
  const stored = storedAmount(
    profiles.data?.find((p) => p.id === profileId)?.retirementBudgetAmount,
    null,
  );
  return {
    /** The typed yearly amount as whole-dollar digits (the editor's form),
     *  or null for none or one that can't be read (the projection notes it). */
    amount: stored === null ? null : String(Math.round(stored)),
    setAmount: (value: string | null) =>
      save({ retirementBudgetAmount: value === null ? null : Number(value) }),
    setProfileId: (id: number | null) =>
      save({ retirementBudgetProfileId: id }),
    setColumn: (column: number | null) =>
      save({ retirementBudgetColumn: column }),
  };
}
