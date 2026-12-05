"use client";

/**
 * Retirement Profile tab panel (the Budget page's "Projection Assumptions" card). Runs its own
 * `getProjectionMetadata` query and writes via `retirementSettings.upsert`; the decumulation-budget
 * keys live in `app_settings`, shared with the Retirement page. Edits are admin-only.
 */

import { useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { toast } from "@/lib/hooks/use-toast";
import { Skeleton, SkeletonChart } from "@/components/ui/skeleton";
import { QueryBoundary, queryPending } from "@/components/ui/query-boundary";
import { trpc } from "@/lib/trpc";
import { useUser, isAdmin } from "@/lib/context/user-context";
import { useDebouncedValue } from "@/lib/hooks/use-debounced-value";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { InlineEdit } from "@/components/ui/inline-edit";
import { formatPercent } from "@/lib/utils/format";
import { EmptyState } from "@/components/ui/empty-state";
import { HelpTip } from "@/components/ui/help-tip";
import { IRS_LIMIT_GROWTH_RATE } from "@/lib/constants";
import {
  SK_IRS_LIMIT_GROWTH_RATE,
  SK_RETIREMENT_DECUMULATION_BUDGET_COL,
  SK_RETIREMENT_DECUMULATION_BUDGET_PROFILE_ID,
  SK_RETIREMENT_DECUMULATION_EXPENSE_OVERRIDE,
} from "@/lib/constants/settings-keys";
import { SocialSecuritySection } from "@/components/retirement/sections/social-security";
import { TaxesSection } from "@/components/retirement/sections/taxes";
import { HealthcareSection } from "@/components/retirement/sections/healthcare";
import { RmdHandlingSection } from "@/components/retirement/sections/rmd-handling";
import { GlidePathSection } from "@/components/retirement/sections/glide-path";
import { TimelineSection } from "@/components/retirement/sections/timeline";
import { IncomeSection } from "@/components/retirement/sections/income";
import { StrategyParamsSection } from "@/components/retirement/sections/strategy-params";
import { StrategyPickerSection } from "@/components/retirement/sections/strategy-picker";
import { PerPhaseBudgetSection } from "@/components/retirement/sections/per-phase-budget";
import { RaiseAndRateSection } from "@/components/retirement/sections/raise-and-rate";
import type { UpsertSettingsMutation } from "@/components/retirement/sections/types";
import {
  decimalToWhole,
  wholeToDecimal,
} from "@/components/retirement/sections/helpers";
import { buildSettingsPatch } from "@/components/retirement/sections/settings-patch";
import { usePersistedSetting } from "@/lib/hooks/use-persisted-setting";
import {
  useIntegerSetting,
  useProfileIdSetting,
} from "@/lib/hooks/use-profile-id-setting";
import { useActiveContributionProfile } from "@/lib/hooks/use-active-contrib-profile";
import { useActiveSalaryProfile } from "@/lib/hooks/use-active-salary-profile";
import { useEffectiveProfileId } from "@/lib/hooks/use-effective-profile-id";
import { StrategyGuideButton } from "@/components/retirement/strategy-guide-panel";
import { CardBoundary } from "@/components/dashboard/utils";
import { profileSelectionFrom } from "@/lib/pure/household/profile-selection";

export function RetirementProfileTab({
  profileId,
}: {
  /** Retirement profile to view without activating it; omit to use the active profile
   *  (resolved server-side). */
  profileId?: number | null;
} = {}) {
  const currentYear = new Date().getFullYear();
  const user = useUser();
  const admin = isAdmin(user);
  const { data: appSettings } = trpc.settings.appSettings.list.useQuery();
  const irsLimitGrowthRow = appSettings?.find(
    (s) => s.key === SK_IRS_LIMIT_GROWTH_RATE,
  );
  const irsLimitGrowthRate =
    irsLimitGrowthRow && Number.isFinite(Number(irsLimitGrowthRow.value))
      ? Number(irsLimitGrowthRow.value)
      : IRS_LIMIT_GROWTH_RATE;
  const utils = trpc.useUtils();
  const [decumulationBudgetProfileId, setDecumulationBudgetProfileId] =
    useProfileIdSetting(SK_RETIREMENT_DECUMULATION_BUDGET_PROFILE_ID);
  const [decumulationBudgetColumn, setDecumulationBudgetColumn] =
    useIntegerSetting(SK_RETIREMENT_DECUMULATION_BUDGET_COL, null);
  const [decumulationExpenseOverride, setDecumulationExpenseOverride] =
    usePersistedSetting<string | null>(
      SK_RETIREMENT_DECUMULATION_EXPENSE_OVERRIDE,
      null,
    );
  const [contributionProfileId, setContributionProfileId] =
    useActiveContributionProfile();
  const contributionProfilesQuery = trpc.contributionProfile.list.useQuery();
  const contributionProfiles = contributionProfilesQuery.data ?? [];
  const [salaryProfileId, setSalaryProfileId] = useActiveSalaryProfile();
  const salaryProfilesQuery = trpc.salaryProfile.list.useQuery();
  const salaryProfiles = salaryProfilesQuery.data ?? [];

  const { profileId: effectiveContributionProfileId } = useEffectiveProfileId(
    "contribution",
    {
      validIds: contributionProfiles.map((p) => p.id),
      localSelection: null,
      activeProfileId: contributionProfileId,
    },
  );
  const { profileId: effectiveSalaryProfileId } = useEffectiveProfileId(
    "salary",
    {
      validIds: salaryProfiles.map((p) => p.id),
      localSelection: null,
      activeProfileId: salaryProfileId,
    },
  );

  // No snapshot selector on this tab (that stayed with ProjectionCard on the
  // Retirement page) — settings/perPersonSettings/budgetProfileSummaries
  // don't depend on which portfolio snapshot is selected.
  const baseInput = useMemo(
    () => ({
      selection: profileSelectionFrom({
        contributionProfileId: effectiveContributionProfileId,
        salaryProfileId: effectiveSalaryProfileId,
        decumulationBudgetProfileId: decumulationBudgetProfileId,
        decumulationBudgetColumn: decumulationBudgetColumn,
        decumulationExpenseOverride: decumulationExpenseOverride
          ? parseFloat(decumulationExpenseOverride)
          : null,
        retirementProfileId: profileId,
      }),
    }),
    [
      effectiveContributionProfileId,
      effectiveSalaryProfileId,
      decumulationBudgetProfileId,
      decumulationBudgetColumn,
      decumulationExpenseOverride,
      profileId,
    ],
  );
  const debouncedEngineInput = useDebouncedValue(baseInput, 600);
  const metadata = trpc.projection.getProjectionMetadata.useQuery(
    debouncedEngineInput,
    { placeholderData: (prev) => prev },
  );
  const { data } = metadata;
  // Withdrawal-policy optimizer, queried here and passed to TaxesSection as a prop. `baseInput`
  // carries the viewed profile ids, so it resolves the same data as getProjectionMetadata.
  // Explicit 5-minute staleTime: balances don't change meaningfully mid-session.
  const bracketOptimizerQuery =
    trpc.projection.computeWithdrawalBracketOptimizer.useQuery(baseInput, {
      staleTime: 5 * 60 * 1000,
    });
  // Every InlineEdit here saves through upsertSettings and nothing on this page shows the
  // recompute, so a toast confirms it is queued. Debounced: a burst of edits gives one toast.
  const recalcToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyRecalcQueued = useCallback(() => {
    if (recalcToastTimer.current) clearTimeout(recalcToastTimer.current);
    recalcToastTimer.current = setTimeout(() => {
      recalcToastTimer.current = null;
      toast.info(
        "Retirement settings updated — your projection will recalculate next time you view it.",
      );
    }, 1000);
  }, []);

  // Retirement Age, Rule of 55, Projection Through, SS Start Age and SS Benefit
  // live in `retirement_profile_people`, so they write through these two
  // mutations (routers/retirement/profile-people.ts), not retirementSettings.upsert.
  const upsertProfilePerson =
    trpc.retirement.retirementProfilePeople.upsertPerson.useMutation({
      onSuccess: () => {
        utils.retirement.invalidate();
        utils.projection.invalidate();
        notifyRecalcQueued();
      },
    });
  const upsertProfileHouseholdFields =
    trpc.retirement.retirementProfilePeople.upsertHouseholdFields.useMutation({
      onSuccess: () => {
        utils.retirement.invalidate();
        utils.projection.invalidate();
        notifyRecalcQueued();
      },
    });

  // Per-person "Pre-Retirement Raise". Writes only the per-person raise rate
  // for one (profile, person).
  const upsertPersonRaiseRate =
    trpc.retirement.retirementSettings.upsertPersonRaiseRate.useMutation({
      onSuccess: () => {
        utils.retirement.invalidate();
        utils.projection.invalidate();
        notifyRecalcQueued();
      },
    });

  const upsertSettings = trpc.retirement.retirementSettings.upsert.useMutation({
    onMutate: async (newSettings) => {
      await utils.projection.getProjectionMetadata.cancel();
      const defined = Object.fromEntries(
        // Callers reach this through a cast (UpsertSettingsMutation): a patch may carry an explicit undefined, which must not overwrite.
        Object.entries(newSettings).filter(([, v]) => v !== undefined),
      );
      utils.projection.getProjectionMetadata.setData(
        debouncedEngineInput,
        (old) => {
          if (!old || !("settings" in old)) return old;
          return {
            ...old,
            settings: { ...old.settings, ...defined },
          } as typeof old;
        },
      );
    },
    onSuccess: () => {
      utils.retirement.invalidate();
      utils.projection.invalidate();
      notifyRecalcQueued();
    },
  });
  // tRPC infers the narrow withdrawalStrategy union and drops null from optional fields, while
  // Settings mirrors the raw DB shape; buildSettingsPatch only sends fields Zod accepts.
  const upsertSettingsMutation =
    upsertSettings as unknown as UpsertSettingsMutation; // eslint-disable-line no-restricted-syntax

  // Only called with "retirementAge" or "endAge", both stored per person on
  // `retirement_profile_people`, so they can't go through upsertSettings.
  const handleRetirementSettingUpdate = useCallback(
    (field: string, value: string) => {
      const settings = data && "settings" in data ? data.settings : null;
      if (!settings || settings.profileId == null) return;
      const numVal = parseInt(value, 10);
      if (isNaN(numVal)) return;
      if (field === "endAge") {
        upsertProfileHouseholdFields.mutate({
          profileId: settings.profileId,
          endAge: numVal,
        });
        return;
      }
      if (field === "retirementAge") {
        upsertProfilePerson.mutate({
          profileId: settings.profileId,
          personId: settings.personId,
          retirementAge: numVal,
        });
        return;
      }
    },
    [data, upsertProfileHouseholdFields, upsertProfilePerson],
  );

  const handleSettingPercentUpdate = useCallback(
    (field: string, wholePercent: string) => {
      const settings = data && "settings" in data ? data.settings : null;
      const decimal = wholeToDecimal(wholePercent);
      if (!settings || decimal == null) return;
      upsertSettingsMutation.mutate(
        buildSettingsPatch(settings, { [field]: decimal }),
      );
    },
    [data, upsertSettingsMutation],
  );

  const handlePerPersonRetirementAge = useCallback(
    (personId: number, newAge: number) => {
      const settings = data && "settings" in data ? data.settings : null;
      if (!settings || settings.profileId == null || isNaN(newAge)) return;
      upsertProfilePerson.mutate({
        profileId: settings.profileId,
        personId,
        retirementAge: newAge,
      });
    },
    [data, upsertProfilePerson],
  );

  const handlePerPersonRuleOf55Override = useCallback(
    (personId: number, ruleOf55Override: boolean) => {
      const settings = data && "settings" in data ? data.settings : null;
      if (!settings || settings.profileId == null) return;
      upsertProfilePerson.mutate({
        profileId: settings.profileId,
        personId,
        ruleOf55Override,
      });
    },
    [data, upsertProfilePerson],
  );

  const handlePerPersonRaiseRate = useCallback(
    (personId: number, wholePercent: string) => {
      const settings = data && "settings" in data ? data.settings : null;
      const rate = wholeToDecimal(wholePercent);
      if (!settings || settings.profileId == null || rate == null) return;
      upsertPersonRaiseRate.mutate({
        profileId: settings.profileId,
        personId,
        salaryAnnualIncrease: rate,
      });
    },
    [data, upsertPersonRaiseRate],
  );

  if (queryPending(metadata)) {
    return (
      <QueryBoundary
        query={metadata}
        what="retirement profile"
        fallback={
          <div className="space-y-4">
            <Skeleton className="h-8 w-1/3" />
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <SkeletonChart height={128} />
              <SkeletonChart height={128} />
              <SkeletonChart height={128} />
            </div>
          </div>
        }
      />
    );
  }

  if (!data || !("settings" in data)) {
    return (
      <EmptyState
        message="No retirement data available."
        hint="Configure retirement settings (age, return rates, contribution strategy) in Settings to see projections."
      />
    );
  }

  const { settings, returnRateSummary, perPersonSettings, selectedScenario } =
    data;

  return (
    <CardBoundary title="Projection Assumptions">
      <Card title="Projection Assumptions" className="mb-6">
        <div className="space-y-4">
          {/* Two-column layout: Timeline+Income (left) | Retirement budget and strategy (right) */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Left column: Timeline + Income */}
            <div className="bg-surface-sunken space-y-4 rounded-lg p-3">
              <TimelineSection
                settings={settings}
                currentYear={currentYear}
                perPersonSettings={perPersonSettings}
                handlePerPersonRetirementAge={handlePerPersonRetirementAge}
                handlePerPersonRuleOf55Override={
                  handlePerPersonRuleOf55Override
                }
                handleRetirementSettingUpdate={handleRetirementSettingUpdate}
                handleGapYearSetting={(patch) =>
                  upsertSettingsMutation.mutate(
                    buildSettingsPatch(settings, patch),
                  )
                }
                isEditable={admin}
              />

              <IncomeSection
                settings={settings}
                perPersonSettings={perPersonSettings}
                combinedSalary={data.combinedSalary}
                people={data.people}
                salaryByPerson={data.salaryByPerson}
                upsertSettings={upsertSettingsMutation}
                handleSettingPercentUpdate={handleSettingPercentUpdate}
                handlePerPersonRaiseRate={handlePerPersonRaiseRate}
                contributionProfiles={contributionProfiles}
                contributionProfileId={contributionProfileId}
                setContributionProfileId={setContributionProfileId}
                salaryProfiles={salaryProfiles}
                salaryProfileId={salaryProfileId}
                setSalaryProfileId={setSalaryProfileId}
                isEditable={admin}
              />
            </div>

            {/* Right column: Retirement budget and strategy */}
            <div className="bg-surface-sunken rounded-lg p-3">
              <div className="mb-2 flex items-center gap-2">
                <h4 className="text-label text-muted font-semibold tracking-wider uppercase">
                  Retirement budget and strategy
                </h4>
                <Badge color="indigo">Baseline + Simulation</Badge>
                <div className="flex-1 border-t" />
                <StrategyGuideButton />
              </div>

              <StrategyPickerSection
                settings={settings}
                upsertSettings={upsertSettingsMutation}
                hasBudgetLink={!!data.accumulationBudgetProfileId}
                isEditable={admin}
              />

              <PerPhaseBudgetSection
                settings={settings}
                budgetProfileSummaries={data.budgetProfileSummaries}
                decumulationBudgetProfileId={data.decumulationBudgetProfileId}
                decumulationBudgetColumn={data.decumulationBudgetColumn}
                decumulationExpenseOverride={decumulationExpenseOverride}
                setDecumulationExpenseOverride={setDecumulationExpenseOverride}
                setDecumulationBudgetProfileId={setDecumulationBudgetProfileId}
                setDecumulationBudgetCol={setDecumulationBudgetColumn}
                isEditable={admin}
              />

              <RaiseAndRateSection
                settings={settings}
                handleSettingPercentUpdate={handleSettingPercentUpdate}
                isEditable={admin}
              />

              <StrategyParamsSection
                settings={settings}
                upsertSettings={upsertSettingsMutation}
                isEditable={admin}
              />
            </div>
          </div>

          {/* Plan Assumptions */}
          <div className="bg-surface-sunken rounded-lg p-3">
            <div className="mb-2 flex items-center gap-2">
              <h4 className="text-label text-muted font-semibold tracking-wider uppercase">
                Plan Assumptions
              </h4>
              <Badge color="indigo">Baseline</Badge>
              <div className="flex-1 border-t" />
            </div>
            <div className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
              <div>
                <span className="text-muted">
                  Inflation
                  <HelpTip text="Constant CPI rate used for the deterministic projection — expense growth and real-dollar conversions. In simulation mode, this is replaced by the Stochastic Inflation setting from your simulation preset (View Assumptions)." />
                </span>
                <div className="font-medium">
                  <InlineEdit
                    value={decimalToWhole(settings.annualInflation)}
                    onSave={(v) =>
                      handleSettingPercentUpdate("annualInflation", v)
                    }
                    formatDisplay={(v) => formatPercent(Number(v) / 100, 2)}
                    parseInput={(v) => v.replace(/[^0-9.]/g, "")}
                    type="number"
                    className="text-sm"
                    isEditable={admin}
                  />
                </div>
              </div>
              <div>
                <span className="text-muted">
                  IRS Limit Growth
                  <HelpTip text="How fast 401k/IRA/HSA contribution limits are assumed to rise in years past the newest IRS figures. Click the rate to change it in Reference Data." />
                </span>
                <Link
                  href="/settings?tab=taxdata&section=limits"
                  className="font-medium hover:underline"
                >
                  {formatPercent(irsLimitGrowthRate, 1)}/yr
                </Link>
              </div>
            </div>
          </div>
          {/* Advanced settings */}
          <>
            <SocialSecuritySection
              settings={settings}
              perPersonSettings={perPersonSettings}
              upsertPerson={upsertProfilePerson}
              upsertHouseholdFields={upsertProfileHouseholdFields}
              isEditable={admin}
              contributionProfileId={
                effectiveContributionProfileId ?? undefined
              }
              salaryProfileId={effectiveSalaryProfileId ?? undefined}
            />

            <TaxesSection
              settings={settings}
              selectedScenario={selectedScenario}
              upsertSettings={upsertSettingsMutation}
              isEditable={admin}
              optimizer={bracketOptimizerQuery.data}
            />

            <HealthcareSection
              settings={settings}
              upsertSettings={upsertSettingsMutation}
              isEditable={admin}
            />

            <RmdHandlingSection
              settings={settings}
              upsertSettings={upsertSettingsMutation}
              isEditable={admin}
            />

            <GlidePathSection returnRateSummary={returnRateSummary} />
          </>
        </div>
      </Card>
    </CardBoundary>
  );
}
