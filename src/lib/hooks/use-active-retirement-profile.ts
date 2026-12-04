"use client";

import { trpc } from "@/lib/trpc";
import { useProfileIdSetting } from "@/lib/hooks/use-profile-id-setting";
import {
  resolveRetirementProfileIdFrom,
  retirementProfileIsFallback,
} from "@/lib/pure/household/retirement-profile";
import { SK_ACTIVE_RETIREMENT_PROFILE_ID } from "@/lib/constants/settings-keys";

/** The active Retirement Profile ID, read as the server reads it (resolveRetirementProfileIdFrom):
 *  a saved id that names no profile reads as the lowest-id one, and the last item says so, as
 *  the Projection's setup notes do. Use this instead of usePersistedSetting. */
export function useActiveRetirementProfile(): [
  number | null,
  (id: number | null) => void,
  boolean,
] {
  const utils = trpc.useUtils();
  // Retirement Profile CRUD is admin-only, so the admin-gated generic upsert is
  // the right endpoint; this wrapper adds the invalidation that switching the
  // active profile needs (retirement/projection queries hold stale data).
  const upsertWithInvalidation = trpc.settings.appSettings.upsert.useMutation({
    // See useActiveContributionProfile's matching comment — batched instead of
    // uncoordinated calls.
    onSuccess: () =>
      Promise.all([
        utils.settings.appSettings.list.invalidate(),
        utils.retirement.invalidate(),
        utils.projection.invalidate(),
        utils.brokerage.invalidate(),
        utils.budget.invalidate(),
        utils.savings.invalidate(),
      ]),
  });
  const [savedId, setActiveId] = useProfileIdSetting(
    SK_ACTIVE_RETIREMENT_PROFILE_ID,
    {
      writeVia: (id) =>
        upsertWithInvalidation.mutateAsync({
          key: SK_ACTIVE_RETIREMENT_PROFILE_ID,
          value: id,
        }),
    },
  );
  const { data: profiles } = trpc.retirement.retirementProfiles.list.useQuery();
  const saved = [{ key: SK_ACTIVE_RETIREMENT_PROFILE_ID, value: savedId }];
  if (!profiles) return [savedId, setActiveId, false];
  return [
    resolveRetirementProfileIdFrom(saved, profiles),
    setActiveId,
    retirementProfileIsFallback(saved, profiles),
  ];
}
