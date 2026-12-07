"use client";

/** Year-by-year expense adjustments panel for the Relocation calculator.
 *  Stateless — all state flows via props.
 */

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils/format";
import { clampBudgetColumn } from "@/lib/pure/budget/item-amount";
import { yearAdjustmentGap } from "@/lib/pure/retirement/year-adjustment-gap";
import { yearAdjustmentBudget } from "@/lib/pure/retirement/year-adjustment-budget";
import { yearAdjustmentGapLabel } from "@/lib/config/display-labels/relocation";
import type { RelocationBudgetInfo, YearAdjustmentRow } from "./types";

export type RelocAdjFormState = {
  year: string;
  monthlyExpenses: string;
  profileId: string;
  budgetColumn: string;
  notes: string;
};

type Props = {
  budgetInfo: RelocationBudgetInfo;
  relocYearAdjustments: YearAdjustmentRow[];
  setRelocYearAdjustments: React.Dispatch<
    React.SetStateAction<YearAdjustmentRow[]>
  >;
  relocAdjMode: "manual" | "profile";
  setRelocAdjMode: React.Dispatch<React.SetStateAction<"manual" | "profile">>;
  relocAdjForm: RelocAdjFormState;
  setRelocAdjForm: React.Dispatch<React.SetStateAction<RelocAdjFormState>>;
};

export function RelocationYearAdjustments({
  budgetInfo: { relocationProfiles: profiles },
  relocYearAdjustments,
  setRelocYearAdjustments,
  relocAdjMode,
  setRelocAdjMode,
  relocAdjForm,
  setRelocAdjForm,
}: Props) {
  const [showRelocAdjForm, setShowRelocAdjForm] = useState(false);
  const id = useId();
  return (
    <div className="border-t pt-3">
      <div className="mb-2 flex items-center justify-between">
        <h4 className="text-secondary text-sm font-medium">
          Year-by-Year Expense Adjustments
        </h4>
        <button
          className="text-xs text-blue-600 hover:underline"
          onClick={() => setShowRelocAdjForm(!showRelocAdjForm)}
        >
          {showRelocAdjForm ? "Cancel" : "+ Add Adjustment"}
        </button>
      </div>

      {relocYearAdjustments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {relocYearAdjustments.map((adj) => {
            const adjLabel = adjustmentChipLabel(adj, profiles);
            return (
              <div
                key={adj.id}
                className="flex items-center gap-1 rounded bg-blue-50 px-2 py-1 text-xs text-blue-700 dark:bg-blue-900/20 dark:text-blue-300"
              >
                <span>
                  {adj.year}: {adjLabel}
                </span>
                {adj.notes && (
                  <span className="text-blue-400">({adj.notes})</span>
                )}
                <button
                  className="ml-1 text-blue-400 hover:text-red-600"
                  onClick={() =>
                    setRelocYearAdjustments((prev) =>
                      prev.filter((a) => a.id !== adj.id),
                    )
                  }
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}

      {showRelocAdjForm && (
        <div className="mb-2 space-y-2 text-sm">
          <div className="flex items-end gap-2">
            <div>
              <label
                htmlFor={`${id}-year`}
                className="text-muted block text-xs"
              >
                Year
              </label>
              <input
                id={`${id}-year`}
                type="number"
                className="w-20 rounded border px-2 py-1 text-sm"
                value={relocAdjForm.year}
                onChange={(e) =>
                  setRelocAdjForm((f) => ({ ...f, year: e.target.value }))
                }
              />
            </div>
            <div>
              <label
                htmlFor={`${id}-source`}
                className="text-muted block text-xs"
              >
                Source
              </label>
              <select
                id={`${id}-source`}
                className="rounded border px-2 py-1 text-sm"
                value={relocAdjMode}
                onChange={(e) =>
                  setRelocAdjMode(e.target.value as "manual" | "profile")
                }
              >
                <option value="manual">Manual</option>
                <option value="profile">Budget Profile</option>
              </select>
            </div>
            {relocAdjMode === "manual" ? (
              <div>
                <label
                  htmlFor={`${id}-monthly`}
                  className="text-muted block text-xs"
                >
                  Monthly Expenses
                </label>
                <input
                  id={`${id}-monthly`}
                  type="number"
                  className="w-28 rounded border px-2 py-1 text-sm"
                  placeholder="$"
                  value={relocAdjForm.monthlyExpenses}
                  onChange={(e) =>
                    setRelocAdjForm((f) => ({
                      ...f,
                      monthlyExpenses: e.target.value,
                    }))
                  }
                />
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor={`${id}-profile`}
                    className="text-muted block text-xs"
                  >
                    Profile
                  </label>
                  <select
                    id={`${id}-profile`}
                    className="rounded border px-2 py-1 text-sm"
                    value={relocAdjForm.profileId || ""}
                    onChange={(e) => {
                      setRelocAdjForm((f) => ({
                        ...f,
                        profileId: e.target.value,
                        budgetColumn: "0",
                      }));
                    }}
                  >
                    <option value="">Select…</option>
                    {profiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                {renderAdjustmentPreview(
                  profiles,
                  id,
                  relocAdjForm,
                  setRelocAdjForm,
                )}
              </>
            )}
            <div>
              <label
                htmlFor={`${id}-notes`}
                className="text-muted block text-xs"
              >
                Notes
              </label>
              <input
                id={`${id}-notes`}
                type="text"
                className="w-32 rounded border px-2 py-1 text-sm"
                placeholder="e.g. Cut dining"
                value={relocAdjForm.notes}
                onChange={(e) =>
                  setRelocAdjForm((f) => ({ ...f, notes: e.target.value }))
                }
              />
            </div>
            <Button
              size="xs"
              onClick={() => {
                const year = parseInt(relocAdjForm.year);
                if (isNaN(year)) return;
                if (relocAdjMode === "profile") {
                  const profId = Number(relocAdjForm.profileId);
                  if (!profId) return;
                  const col = Number(relocAdjForm.budgetColumn);
                  setRelocYearAdjustments((prev) => {
                    const filtered = prev.filter((a) => a.year !== year);
                    return [
                      ...filtered,
                      {
                        id: crypto.randomUUID(),
                        year,
                        monthlyExpenses: 0,
                        budget: { profileId: profId, column: col },
                        notes: relocAdjForm.notes || undefined,
                      },
                    ].sort((a, b) => a.year - b.year);
                  });
                } else {
                  const monthly = parseFloat(relocAdjForm.monthlyExpenses);
                  if (isNaN(monthly) || monthly < 0) return;
                  setRelocYearAdjustments((prev) => {
                    const filtered = prev.filter((a) => a.year !== year);
                    return [
                      ...filtered,
                      {
                        id: crypto.randomUUID(),
                        year,
                        monthlyExpenses: monthly,
                        notes: relocAdjForm.notes || undefined,
                      },
                    ].sort((a, b) => a.year - b.year);
                  });
                }
                setRelocAdjForm({
                  year: String(year + 1),
                  monthlyExpenses: "",
                  profileId: relocAdjForm.profileId,
                  budgetColumn: relocAdjForm.budgetColumn,
                  notes: "",
                });
                setShowRelocAdjForm(false);
              }}
            >
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A saved adjustment's chip: its profile and column (a missing profile or column named), else its typed amount (one below $0 named: its year spends the budget). */
function adjustmentChipLabel(
  adj: YearAdjustmentRow,
  profiles: Props["budgetInfo"]["relocationProfiles"],
): string {
  const gap = yearAdjustmentGap(adj, profiles);
  const typed = `${formatCurrency(adj.monthlyExpenses)}/mo`;
  const budget = yearAdjustmentBudget(adj);
  const adjProf = budget && profiles.find((p) => p.id === budget.profileId);
  if (gap)
    return yearAdjustmentGapLabel(gap, {
      typed,
      profileName: adjProf ? adjProf.name : "",
    });
  // With no gap, a named profile exists and has its column.
  if (!budget || !adjProf || budget.column == null) return typed;
  return `${adjProf.name}${adjProf.columnLabels.length > 1 ? ` / ${adjProf.columnLabels[clampBudgetColumn(adjProf, budget.column)] ?? ""}` : ""}`;
}

/** The add form's selected budget profile and column, previewed from the relocation scenario's totals. */
function renderAdjustmentPreview(
  profiles: Props["budgetInfo"]["relocationProfiles"],
  id: string,
  relocAdjForm: Props["relocAdjForm"],
  setRelocAdjForm: Props["setRelocAdjForm"],
) {
  const selectedProf = profiles.find(
    (p) => p.id === Number(relocAdjForm.profileId),
  );
  const labels = selectedProf?.columnLabels ?? [];
  const months = selectedProf?.columnMonths ?? null;
  const totals = selectedProf?.columnTotals ?? [];
  if (months) {
    return (
      <Badge color="amber" size="sm" case="normal" className="self-end">
        Weighted:{" "}
        {formatCurrency((selectedProf?.weightedAnnualTotal ?? 0) / 12)}
        /mo
      </Badge>
    );
  }
  if (labels.length >= 2) {
    return (
      <div>
        <label htmlFor={`${id}-column`} className="text-muted block text-xs">
          Column
        </label>
        <select
          id={`${id}-column`}
          className="rounded border px-2 py-1 text-sm"
          value={relocAdjForm.budgetColumn}
          onChange={(e) =>
            setRelocAdjForm((f) => ({
              ...f,
              budgetColumn: e.target.value,
            }))
          }
        >
          {labels.map((label, index) => (
            <option key={label} value={index}>
              {label} ({formatCurrency(totals[index] ?? 0)}/mo)
            </option>
          ))}
        </select>
      </div>
    );
  }
  return null;
}
