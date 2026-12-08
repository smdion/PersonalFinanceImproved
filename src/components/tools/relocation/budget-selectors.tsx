"use client";

/** Profile/column/override selectors for current + relocation budgets, plus
 *  contribution profile selectors. Stateless — all state flows via props.
 */

import { useId, type ChangeEvent } from "react";
import { HelpTip } from "@/components/ui/help-tip";
import { Badge } from "@/components/ui/badge";
import { StoredDataNotes } from "@/components/ui/stored-data-notes";
import { formatCurrency } from "@/lib/utils/format";
import { clampBudgetColumn } from "@/lib/pure/budget/item-amount";
import type {
  RelocationBudgetInfo,
  RelocationContributionProfile,
  ContributionProfileListItem,
} from "./types";

type Props = {
  budgetInfo: RelocationBudgetInfo;

  // Current budget
  effectiveCurrentProfileId: number;
  setRelocCurrentProfileId: (id: number) => void;
  relocCurrentCol: number;
  setRelocCurrentCol: (col: number) => void;
  relocCurrentOverride: string;
  setRelocCurrentOverride: (value: string) => void;

  // Target (relocation) budget
  effectiveTargetProfileId: number;
  setRelocTargetProfileId: (id: number) => void;
  relocTargetCol: number;
  setRelocTargetCol: (col: number) => void;
  relocTargetOverride: string;
  setRelocTargetOverride: (value: string) => void;

  // Contribution profile pickers
  contributionProfiles: ContributionProfileListItem[];
  effectiveCurrentContributionProfileId: number | null;
  setRelocCurrentContributionProfileId: (id: number) => void;
  effectiveTargetContributionProfileId: number | null;
  setRelocTargetContributionProfileId: (id: number) => void;

  currentContribProfile: RelocationContributionProfile | null | undefined;
  relocationContribProfile: RelocationContributionProfile | null | undefined;
};

/** A Custom monthly amount's change handler: it refuses a negative amount, as the save does. */
function customAmountChange(setValue: (value: string) => void) {
  return (e: ChangeEvent<HTMLInputElement>) => {
    if (Number(e.target.value) >= 0) setValue(e.target.value);
  };
}

export function RelocationBudgetSelectors({
  budgetInfo,
  effectiveCurrentProfileId,
  setRelocCurrentProfileId,
  relocCurrentCol,
  setRelocCurrentCol,
  relocCurrentOverride,
  setRelocCurrentOverride,
  effectiveTargetProfileId,
  setRelocTargetProfileId,
  relocTargetCol,
  setRelocTargetCol,
  relocTargetOverride,
  setRelocTargetOverride,
  contributionProfiles,
  effectiveCurrentContributionProfileId,
  setRelocCurrentContributionProfileId,
  effectiveTargetContributionProfileId,
  setRelocTargetContributionProfileId,
  currentContribProfile,
  relocationContribProfile,
}: Props) {
  const currentProf = budgetInfo.currentProfiles.find(
    (p) => p.id === effectiveCurrentProfileId,
  );
  const targetProf = budgetInfo.relocationProfiles.find(
    (p) => p.id === effectiveTargetProfileId,
  );
  const currentMonths = currentProf?.columnMonths ?? null;
  const targetMonths = targetProf?.columnMonths ?? null;
  const currentWeighted = currentProf?.weightedAnnualTotal ?? null;
  const targetWeighted = targetProf?.weightedAnnualTotal ?? null;
  const id = useId();

  return (
    <>
      {/* Profile + Column selectors */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-4 text-sm">
        {/* Current Budget */}
        <div>
          <label htmlFor={`${id}-current`} className="text-muted mb-1 block">
            Current Budget
            <HelpTip text="Budget profile used for your current living expenses. When a profile has month assignments, the weighted average is used automatically." />
          </label>
          <div className="flex flex-col gap-1">
            <select
              id={`${id}-current`}
              className="rounded border px-2 py-1 text-sm"
              value={effectiveCurrentProfileId}
              onChange={(e) => {
                setRelocCurrentProfileId(Number(e.target.value));
                setRelocCurrentCol(0);
              }}
            >
              {budgetInfo.currentProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {currentMonths ? (
              <Badge color="amber" size="sm" case="normal">
                Weighted: {formatCurrency((currentWeighted ?? 0) / 12)}/mo
                <span className="text-caption text-faint ml-1">
                  (
                  {currentMonths
                    .map(
                      (m, i) =>
                        `${m}mo ${(currentProf?.columnLabels ?? [])[i] ?? ""}`,
                    )
                    .join(" +")}
                  )
                </span>
              </Badge>
            ) : (currentProf?.columnLabels ?? []).length >= 2 ? (
              <select
                aria-label="Current budget column"
                className="rounded border px-2 py-1 text-sm"
                value={clampBudgetColumn(currentProf, relocCurrentCol)}
                onChange={(e) => setRelocCurrentCol(Number(e.target.value))}
              >
                {(currentProf?.columnLabels ?? []).map((label, i) => (
                  <option key={label} value={i}>
                    {label} (
                    {formatCurrency((currentProf?.columnTotals ?? [])[i] ?? 0)}
                    /mo)
                  </option>
                ))}
              </select>
            ) : null}
            {/* Override */}
            <div className="flex items-center gap-1">
              <span className="text-caption text-faint">Custom:</span>
              <input
                aria-label="Current budget custom monthly amount"
                type="number"
                className="w-24 rounded border px-2 py-0.5 text-xs"
                placeholder="$/mo"
                value={relocCurrentOverride}
                onChange={customAmountChange(setRelocCurrentOverride)}
              />
              {relocCurrentOverride && (
                <button
                  className="text-caption text-red-400 hover:text-red-600"
                  onClick={() => setRelocCurrentOverride("")}
                >
                  clear
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="text-faint self-center pt-6">→</div>

        {/* Relocation Budget */}
        <div>
          <label htmlFor={`${id}-relocation`} className="text-muted mb-1 block">
            Relocation Budget
            <HelpTip text="Budget profile for projected expenses after relocating. Use the custom field to enter a monthly amount." />
          </label>
          <div className="flex flex-col gap-1">
            <select
              id={`${id}-relocation`}
              className="rounded border px-2 py-1 text-sm"
              value={effectiveTargetProfileId}
              onChange={(e) => {
                setRelocTargetProfileId(Number(e.target.value));
                setRelocTargetCol(0);
              }}
            >
              {budgetInfo.relocationProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {targetMonths ? (
              <Badge color="amber" size="sm" case="normal">
                Weighted: {formatCurrency((targetWeighted ?? 0) / 12)}/mo
                <span className="text-caption text-faint ml-1">
                  (
                  {targetMonths
                    .map(
                      (m, i) =>
                        `${m}mo ${(targetProf?.columnLabels ?? [])[i] ?? ""}`,
                    )
                    .join(" +")}
                  )
                </span>
              </Badge>
            ) : (targetProf?.columnLabels ?? []).length >= 2 ? (
              <select
                aria-label="Relocation budget column"
                className="rounded border px-2 py-1 text-sm"
                value={clampBudgetColumn(targetProf, relocTargetCol)}
                onChange={(e) => setRelocTargetCol(Number(e.target.value))}
              >
                {(targetProf?.columnLabels ?? []).map((label, i) => (
                  <option key={label} value={i}>
                    {label} (
                    {formatCurrency((targetProf?.columnTotals ?? [])[i] ?? 0)}
                    /mo)
                  </option>
                ))}
              </select>
            ) : null}
            {/* Override */}
            <div className="flex items-center gap-1">
              <span className="text-caption text-faint">Custom:</span>
              <input
                aria-label="Relocation budget custom monthly amount"
                type="number"
                className="w-24 rounded border px-2 py-0.5 text-xs"
                placeholder="$/mo"
                value={relocTargetOverride}
                onChange={customAmountChange(setRelocTargetOverride)}
              />
              {relocTargetOverride && (
                <button
                  className="text-caption text-red-400 hover:text-red-600"
                  onClick={() => setRelocTargetOverride("")}
                >
                  clear
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Contribution profile selectors */}
      {contributionProfiles.length > 0 && (
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-4 text-sm">
          <div>
            <label
              htmlFor={`${id}-current-contrib`}
              className="text-muted mb-1 block"
            >
              Current Contributions
              <HelpTip text="Salary and contribution profile for your current scenario. Managed on the Profiles page." />
            </label>
            <select
              id={`${id}-current-contrib`}
              className="w-full rounded border px-2 py-1 text-sm"
              value={effectiveCurrentContributionProfileId ?? ""}
              onChange={(e) =>
                setRelocCurrentContributionProfileId(Number(e.target.value))
              }
            >
              {contributionProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {currentContribProfile && (
              <div className="text-caption text-faint mt-1 flex gap-3">
                <span>
                  Salary: {formatCurrency(currentContribProfile.combinedSalary)}
                </span>
                <span>
                  Contributions:{" "}
                  {formatCurrency(currentContribProfile.annualContributions)}
                  /yr
                </span>
                <span>
                  Match: {formatCurrency(currentContribProfile.employerMatch)}
                  /yr
                </span>
                {currentContribProfile.incompleteAccountIds.length > 0 && (
                  <span
                    className="rounded bg-amber-50 px-0.5 font-semibold text-amber-700"
                    title="Some contribution accounts have no resolvable pay period (missing/ended job) and are excluded from this total."
                  >
                    Incomplete
                  </span>
                )}
                <StoredDataNotes notes={currentContribProfile.notes} />
              </div>
            )}
          </div>
          <div className="text-faint self-center pt-6">→</div>
          <div>
            <label
              htmlFor={`${id}-relocation-contrib`}
              className="text-muted mb-1 block"
            >
              Relocation Contributions
              <HelpTip text="Salary and contribution profile for the relocation scenario. Create profiles on the Profiles page." />
            </label>
            <select
              id={`${id}-relocation-contrib`}
              className="w-full rounded border px-2 py-1 text-sm"
              value={effectiveTargetContributionProfileId ?? ""}
              onChange={(e) =>
                setRelocTargetContributionProfileId(Number(e.target.value))
              }
            >
              {contributionProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {relocationContribProfile && (
              <div className="text-caption text-faint mt-1 flex gap-3">
                <span>
                  Salary:{" "}
                  {formatCurrency(relocationContribProfile.combinedSalary)}
                </span>
                <span>
                  Contributions:{" "}
                  {formatCurrency(relocationContribProfile.annualContributions)}
                  /yr
                </span>
                <span>
                  Match:{" "}
                  {formatCurrency(relocationContribProfile.employerMatch)}
                  /yr
                </span>
                {relocationContribProfile.incompleteAccountIds.length > 0 && (
                  <span
                    className="rounded bg-amber-50 px-0.5 font-semibold text-amber-700"
                    title="Some contribution accounts have no resolvable pay period (missing/ended job) and are excluded from this total."
                  >
                    Incomplete
                  </span>
                )}
                <StoredDataNotes notes={relocationContribProfile.notes} />
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
