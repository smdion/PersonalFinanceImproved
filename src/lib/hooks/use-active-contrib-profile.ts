"use client";

import { trpc } from "@/lib/trpc";
import { useProfileIdSetting } from "@/lib/hooks/use-profile-id-setting";
import { resolveActiveProfileId } from "./active-profile-id";
import { SK_ACTIVE_CONTRIB_PROFILE_ID } from "@/lib/constants/settings-keys";

/**
 * The active Contribution Profile ID from app_settings; a saved id that names no profile
 * reads as none (resolveActiveProfileId), and the last item says it's missing.
 */
export function useActiveContributionProfile(): [
  number | null,
  (id: number | null) => void,
  boolean,
] {
  const utils = trpc.useUtils();
  const setActive = trpc.contributionProfile.setActive.useMutation({
    // Switching the active profile changes input data for every router below,
    // so their cached results are stale; the list mirrors
    // ContributionProfileManager's invalidateProfileDeps plus budget's.
    onSuccess: () =>
      Promise.all([
        utils.settings.appSettings.list.invalidate(),
        utils.contributionProfile.invalidate(),
        utils.contribution.invalidate(),
        utils.paycheck.invalidate(),
        utils.projection.invalidate(),
        utils.retirement.invalidate(),
        utils.brokerage.invalidate(),
        utils.budget.invalidate(),
        utils.savings.invalidate(),
        utils.contribution.accounts.invalidate(),
      ]),
  });
  const [savedId, setActiveId, , unreadable] = useProfileIdSetting(
    SK_ACTIVE_CONTRIB_PROFILE_ID,
    {
      // setActive accepts null to clear the selection.
      writeVia: (id) => setActive.mutateAsync({ id }),
    },
  );
  const { data: profiles } = trpc.contributionProfile.list.useQuery();
  const { id, missing } = resolveActiveProfileId(savedId, profiles, unreadable);
  return [id, setActiveId, missing];
}
