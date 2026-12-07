"use client";

/**
 * Presentational budget summary bar above the grid: profile name, API badge,
 * mode, total and action buttons. Reads BudgetPageContext; no queries/mutations.
 */

import { formatCurrency } from "@/lib/utils/format";
import { FormError } from "@/components/ui/form-error";
import { useBudgetPageContext } from "./budget-page-context";
import { computeTotalSinking, computeUnallocated } from "./helpers";
import { ProfileViewingBadge } from "./profile-viewing-badge";
import { Badge } from "@/components/ui/badge";
import {
  noSyncProfileNote,
  staleSyncLinkNote,
} from "@/lib/config/display-labels";
import { canTakeStep, useUser } from "@/lib/context/user-context";
import type { ColumnResult, PayrollBreakdown, SinkingFundLine } from "./types";

type Props = {
  // Profile display data (not in context — changes when viewing non-active)
  profileDisplay: {
    profileName: string | null | undefined;
    activeProfileName: string | null | undefined;
    isViewingNonActive: boolean;
    onActivate?: () => void;
  };
  // Column display data (not in context — derived from server query result)
  columnDisplay: {
    isWeighted: boolean;
    columnMonths: number[] | null;
    allColumnResults: ColumnResult[] | null | undefined;
    payrollBreakdowns: (PayrollBreakdown | null)[];
    sinkingFunds: SinkingFundLine[];
  };
  // Mutation errors (structural shape for FormError)
  syncErrors: {
    saveError: { message: string } | null;
    pullError: { message: string } | null;
    pushError: { message: string } | null;
  };
  // Sync action state + callbacks
  syncActions: {
    isPulling: boolean;
    isPushing: boolean;
    onPullFromApi: () => void;
    onOpenPushPreview: () => void;
  };
  unsavedCount: number;
  onToggleModeManager: () => void;
  isSavingBatch: boolean;
};

/** The badge naming the budget app and column this profile syncs; amber,
 *  with the note, while the link names a deleted profile. */
function SyncBadge({
  apiService,
  column,
  stale,
}: {
  apiService: string;
  column: string | undefined;
  stale: boolean;
}) {
  const canTake = canTakeStep(useUser());
  return (
    <Badge
      color={stale ? "amber" : "blue"}
      case="normal"
      title={stale ? staleSyncLinkNote(canTake) : undefined}
    >
      ⇄ {apiService.toUpperCase()} → {column ?? "Unknown"}
    </Badge>
  );
}

/** Why this profile shows no sync buttons: the link names another profile, or none is chosen,
 *  so the sync uses the active profile. */
function SyncLinkNote({ linked }: { linked: boolean }) {
  const canTake = canTakeStep(useUser());
  return linked ? (
    <span
      className="text-caption text-amber-600"
      title="Sync buttons are only available on the API-linked profile"
    >
      Sync: linked to another profile
    </span>
  ) : (
    <span
      className="text-caption text-muted"
      title={noSyncProfileNote(canTake)}
    >
      Sync: no profile chosen (uses the active profile)
    </span>
  );
}

export function BudgetSummaryBar({
  profileDisplay,
  columnDisplay,
  syncErrors,
  syncActions,
  unsavedCount,
  onToggleModeManager,
  isSavingBatch,
}: Props) {
  const {
    profileId,
    cols,
    activeColumn,
    apiService,
    apiSyncedProfile,
    apiLinkedColumnIndex,
    canEdit,
    editMode,
  } = useBudgetPageContext();
  const synced = apiSyncedProfile?.id === profileId ? apiSyncedProfile : null;
  const { profileName, activeProfileName, isViewingNonActive, onActivate } =
    profileDisplay;
  const {
    isWeighted,
    columnMonths,
    allColumnResults,
    payrollBreakdowns,
    sinkingFunds,
  } = columnDisplay;
  const totalSinking = computeTotalSinking(sinkingFunds);
  const activeResult = allColumnResults?.[activeColumn];
  const unallocated =
    activeResult && !isWeighted
      ? computeUnallocated(
          payrollBreakdowns[activeColumn]?.netMonthly ?? 0,
          activeResult.totalMonthly,
          totalSinking,
        )
      : null;
  const { saveError, pullError, pushError } = syncErrors;
  const { isPulling, isPushing, onPullFromApi, onOpenPushPreview } =
    syncActions;
  return (
    <div className="bg-surface-sunken mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg px-4 py-3">
      <div className="flex flex-wrap items-center gap-3 sm:gap-6">
        <div className="flex items-center gap-2">
          <ProfileViewingBadge
            profileName={profileName}
            activeProfileName={activeProfileName}
            isViewingNonActive={isViewingNonActive}
            onActivate={canEdit ? onActivate : undefined}
          />
          {apiService && synced && (
            <SyncBadge
              apiService={apiService}
              column={cols[apiLinkedColumnIndex ?? -1]}
              stale={synced.stale}
            />
          )}
        </div>
        <div className="flex items-center gap-4 text-xs">
          {cols.length > 0 && !isWeighted && (
            <span className="text-faint">
              Mode:{" "}
              <span className="text-secondary font-medium">
                {cols[activeColumn] ?? cols[0]}
              </span>
            </span>
          )}
          {isWeighted && (
            <span className="text-faint">
              Weighted{" "}
              <span className="text-caption">
                ({columnMonths?.map((m, i) => `${m}mo ${cols[i]}`).join(" +")})
              </span>
            </span>
          )}
          {unallocated != null && (
            <span
              className="text-faint"
              title="Take-home pay minus budgeted expenses minus sinking funds — what's left unassigned this month"
            >
              Unallocated:{" "}
              <span
                className={`font-medium ${unallocated >= 0 ? "text-emerald-600" : "text-red-600"}`}
              >
                {formatCurrency(unallocated)}
                <span className="text-caption font-normal">/mo</span>
              </span>
            </span>
          )}
          {allColumnResults && (
            <span
              className="text-faint"
              title="Budgeted spending + savings allocations, annualized"
            >
              Total spending + savings:{" "}
              <span className="text-secondary font-semibold">
                {formatCurrency(
                  (isWeighted && columnMonths
                    ? allColumnResults.reduce(
                        (sum, r, i) =>
                          sum + r.totalMonthly * (columnMonths[i] ?? 0),
                        0,
                      )
                    : (allColumnResults[activeColumn]?.totalMonthly ?? 0) *
                      12) +
                    totalSinking * 12,
                )}
                <span className="text-caption text-faint font-normal">/yr</span>
              </span>
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        {canEdit && editMode && unsavedCount > 0 && (
          <span className="text-xs text-amber-600">
            {unsavedCount} unsaved change
            {unsavedCount !== 1 ? "s" : ""}
          </span>
        )}
        {saveError && <FormError error={saveError} prefix="Save failed" />}
        {pullError && <FormError error={pullError} prefix="Pull failed" />}
        {pushError && <FormError error={pushError} prefix="Push failed" />}
        {canEdit && (
          <button
            type="button"
            onClick={onToggleModeManager}
            className="text-caption bg-surface-strong text-muted hover:bg-surface-strong rounded px-2 py-1 font-medium"
          >
            Manage Modes
          </button>
        )}
        {canEdit && apiService != null && synced && (
          <>
            <button
              type="button"
              onClick={onPullFromApi}
              disabled={isPulling}
              className="text-caption rounded bg-blue-100 px-2 py-1 font-medium text-blue-700 hover:bg-blue-200 disabled:opacity-50"
              title={`Pull linked amounts from ${apiService.toUpperCase()} into"${cols[activeColumn]}" mode`}
            >
              {isPulling ? "Pulling…" : `Pull from ${apiService.toUpperCase()}`}
            </button>
            <button
              type="button"
              onClick={onOpenPushPreview}
              disabled={isPushing}
              className="text-caption rounded bg-blue-100 px-2 py-1 font-medium text-blue-700 hover:bg-blue-200 disabled:opacity-50"
              title={`Push"${cols[activeColumn]}" mode amounts to ${apiService.toUpperCase()}`}
            >
              {isPushing ? "Pushing…" : `Push to ${apiService.toUpperCase()}`}
            </button>
          </>
        )}
        {canEdit && apiService != null && !synced && (
          <SyncLinkNote linked={apiSyncedProfile !== null} />
        )}
        {isSavingBatch && (
          <span className="text-caption text-muted">Saving…</span>
        )}
      </div>
    </div>
  );
}
