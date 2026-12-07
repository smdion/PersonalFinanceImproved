"use client";

/**
 * The plan as a projection input; one builder so every surface hits the same
 * cache entry. `ready` stays false until all inputs load. Year changes and
 * withdrawal settings are left to the server's saved rows.
 */
import { useMemo } from "react";
import type { BoundaryQuery } from "@/components/ui/query-boundary";
import { trpc } from "@/lib/trpc";
import { useProfileIdSetting } from "@/lib/hooks/use-profile-id-setting";
import { useActiveContributionProfile } from "@/lib/hooks/use-active-contrib-profile";
import { useActiveSalaryProfile } from "@/lib/hooks/use-active-salary-profile";
import { useActiveRetirementProfile } from "@/lib/hooks/use-active-retirement-profile";
import { useEffectiveProfileId } from "@/lib/hooks/use-effective-profile-id";
import { defaultDecumulationConfig } from "@/lib/config/account-types";
import { profileSelectionFrom } from "@/lib/pure/household/profile-selection";
import type { ProjectionRequest } from "@/lib/pure/household/profile-selection.schema";

type PlanEngineInput = ProjectionRequest & {
  decumulationDefaults: {
    withdrawalTaxPreference: ReturnType<
      typeof defaultDecumulationConfig
    >["withdrawalTaxPreference"];
  };
};

export function usePlanEngineInput(): {
  input: PlanEngineInput;
  ready: boolean;
  /** The queries `ready` waits on, so a failed one shows (QueryBoundary). */
  gate: readonly BoundaryQuery[];
  /** The resolved ids, for surfaces that show or pass them on. */
  ids: {
    contributionProfileId: number | null;
    salaryProfileId: number | null;
    retirementProfileId: number | null;
    snapshotId: number | null;
  };
  /** The saved snapshot pick isn't an id, so the run reads the latest. */
  snapshotUnreadable: boolean;
} {
  const [activeContributionId] = useActiveContributionProfile();
  const [activeSalaryId] = useActiveSalaryProfile();
  const [activeRetirementId] = useActiveRetirementProfile();
  const contributionProfiles = trpc.contributionProfile.list.useQuery();
  const salaryProfiles = trpc.salaryProfile.list.useQuery();
  const retirementProfiles = trpc.retirement.retirementProfiles.list.useQuery();
  // The query usePersistedSetting reads, for its failure.
  const settings = trpc.settings.appSettings.list.useQuery(undefined, {
    staleTime: 60_000,
  });
  const { profileId: contributionProfileId } = useEffectiveProfileId(
    "contribution",
    {
      validIds: contributionProfiles.data?.map((p) => p.id),
      localSelection: null,
      activeProfileId: activeContributionId,
    },
  );
  const { profileId: salaryProfileId } = useEffectiveProfileId("salary", {
    validIds: salaryProfiles.data?.map((p) => p.id),
    localSelection: null,
    activeProfileId: activeSalaryId,
  });
  const { profileId: retirementProfileId } = useEffectiveProfileId(
    "retirement",
    {
      validIds: retirementProfiles.data?.map((p) => p.id),
      localSelection: null,
      activeProfileId: activeRetirementId,
    },
  );
  const [snapshotId, , snapshotLoaded, snapshotUnreadable] =
    useProfileIdSetting("retirement_snapshot_id");

  const ready =
    snapshotLoaded &&
    contributionProfiles.data !== undefined &&
    salaryProfiles.data !== undefined &&
    retirementProfiles.data !== undefined;

  const input = useMemo(
    (): PlanEngineInput => ({
      selection: profileSelectionFrom({
        contributionProfileId,
        salaryProfileId,
        retirementProfileId,
      }),
      ...(snapshotId != null ? { snapshotId } : {}),
      decumulationDefaults: {
        withdrawalTaxPreference:
          defaultDecumulationConfig().withdrawalTaxPreference,
      },
    }),
    [contributionProfileId, salaryProfileId, retirementProfileId, snapshotId],
  );

  return {
    input,
    ready,
    gate: [contributionProfiles, salaryProfiles, retirementProfiles, settings],
    ids: {
      contributionProfileId,
      salaryProfileId,
      retirementProfileId,
      snapshotId,
    },
    snapshotUnreadable,
  };
}
