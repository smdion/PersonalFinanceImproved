"use client";

/**
 * Left-rail budget profile picker; the parent owns the list, mutations and edit permission,
 * and each row's yearly total fills in from useBudgetProfileTotals. Rename is click-to-edit.
 */

import { formatCurrency } from "@/lib/utils/format";
import {
  budgetApiServiceLabel,
  budgetProfilesMarkedActiveNote,
  staleSyncLinkNote,
  type CanTake,
} from "@/lib/config/display-labels";
import { canTakeStep, useUser } from "@/lib/context/user-context";
import { StoredDataNotes } from "@/components/ui/stored-data-notes";
import { confirm, promptText } from "@/components/ui/confirm-dialog";
import { usePlanNamesUsing } from "@/lib/hooks/use-plans";
import { useBudgetProfileTotals } from "@/lib/hooks/use-budget-profile-totals";
import { planInUseMessage } from "@/lib/pure/household/plans";
import { toast } from "@/lib/hooks/use-toast";
import {
  ProfileListRow,
  ProfileSidebarHeader,
} from "@/components/profiles/profile-sidebar";
import { Badge } from "@/components/ui/badge";
import type { BudgetProfileListEntry } from "./types";

type Props = {
  profiles: BudgetProfileListEntry[];
  displayProfileId: number | null;
  canEdit: boolean;
  /** Rename a profile (click-to-edit on the row name). Called with the
   *  trimmed new name only when it changed. */
  onRename: (profileId: number, newName: string) => void;

  // API link badge
  apiService: string | null | undefined;
  /** budget.listApiActuals' link: the column and the profile marked as synced. */
  apiLink:
    | {
        linkedColumnIndex: number;
        syncedProfile: { id: number; stale: boolean } | null;
      }
    | undefined;

  // Callbacks
  onSelectProfile: (profileId: number) => void;
  onCreateProfile: (name: string) => void;
  onSetActiveProfile: (profileId: number) => void;
  onDeleteProfile: (profileId: number) => void;
  onCloneProfile: (profileId: number, currentName: string) => void;
};

export function BudgetProfileSidebar({
  profiles,
  displayProfileId,
  canEdit,
  onRename,
  apiService,
  apiLink,
  onSelectProfile,
  onCreateProfile,
  onSetActiveProfile,
  onDeleteProfile,
  onCloneProfile,
}: Props) {
  const planNamesUsing = usePlanNamesUsing();
  const canTake = canTakeStep(useUser());
  const { data: totals } = useBudgetProfileTotals();
  const annualTotals = new Map(totals?.map((t) => [t.id, t.annualTotal]));

  return (
    <div className="space-y-1.5">
      <StoredDataNotes notes={markedActiveNotes(profiles, canTake)} />
      <ProfileSidebarHeader
        onCreate={
          canEdit
            ? async () => {
                const name = await promptText(
                  "New budget profile name:",
                  "e.g. Aggressive Savings",
                );
                if (name) onCreateProfile(name);
              }
            : undefined
        }
      />
      {profiles.map((p) => {
        const isViewing = p.id === displayProfileId;
        const annualTotal = annualTotals.get(p.id);
        const columnCount = p.columnLabels.length;
        return (
          <ProfileListRow
            key={p.id}
            name={p.name}
            isSelected={isViewing}
            isActive={p.isActive}
            onSelect={() => onSelectProfile(p.id)}
            onRename={canEdit ? (name) => onRename(p.id, name) : undefined}
            onActivate={
              canEdit && !p.isActive
                ? () => onSetActiveProfile(p.id)
                : undefined
            }
            onClone={canEdit ? () => onCloneProfile(p.id, p.name) : undefined}
            onDelete={
              canEdit && !p.isActive
                ? async () => {
                    const usedBy = planNamesUsing("budget", p.id);
                    if (usedBy.length > 0) {
                      toast.error(planInUseMessage("budget", usedBy));
                      return;
                    }
                    if (
                      await confirm(
                        `Delete profile "${p.name}"? Its budget items and any savings allocations set for this profile will be permanently deleted too.`,
                      )
                    ) {
                      onDeleteProfile(p.id);
                    }
                  }
                : undefined
            }
            metaTag={
              apiService && apiLink?.syncedProfile?.id === p.id
                ? renderApiLinkBadge(apiLink, apiService, p, canTake)
                : undefined
            }
            meta={
              <>
                {annualTotal !== undefined && (
                  <span>{formatCurrency(annualTotal)}/yr</span>
                )}
                <span>
                  {columnCount} mode{columnCount !== 1 ? "s" : ""}
                  {(p.columnMonths as number[] | null) ? " (weighted)" : ""}
                </span>
              </>
            }
          />
        );
      })}
    </div>
  );
}

/** The note naming every profile stored as active, while more than one is. */
function markedActiveNotes(
  profiles: BudgetProfileListEntry[],
  canTake: CanTake,
): string[] {
  const read = profiles.find((p) => p.isActive);
  const others = profiles.filter((p) => p.alsoMarkedActive);
  if (!read || others.length === 0) return [];
  const otherNames = others.map((p) => p.name);
  return [budgetProfilesMarkedActiveNote(read.name, otherNames, canTake)];
}

/** A profile row's badge naming the budget API mode it syncs with. With a
 *  stale link it says the profile syncs only because the link's is deleted. */
function renderApiLinkBadge(
  link: NonNullable<Props["apiLink"]>,
  apiService: string,
  p: BudgetProfileListEntry,
  canTake: CanTake,
) {
  const column = link.linkedColumnIndex;
  const mode = p.columnLabels[column] ?? `Mode ${column}`;
  const stale = link.syncedProfile?.stale === true;
  return (
    <Badge
      color={stale ? "amber" : "blue"}
      case="normal"
      subtle
      className="shrink-0"
      title={
        stale
          ? staleSyncLinkNote(canTake)
          : `This profile's "${mode}" mode two-way syncs with ${budgetApiServiceLabel(apiService)}`
      }
    >
      ⇄ {budgetApiServiceLabel(apiService)} → {mode}
    </Badge>
  );
}
