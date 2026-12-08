"use client";

/** Scenario save/load controls + save dialog for the Relocation calculator.
 *  The parent owns the tRPC queries/mutations; this component only renders
 *  the UI and invokes prop callbacks.
 */

import { useId } from "react";
import type { RelocationScenarioParams } from "@/lib/db/schema";
import { Button } from "@/components/ui/button";

type ScenarioListItem = {
  id: number;
  name: string;
  /** Null for a saved scenario the queries can't take: it can't be loaded. */
  params: RelocationScenarioParams | null;
};

type Props = {
  scenarios: ScenarioListItem[];
  selectedScenarioId: number | null;
  setSelectedScenarioId: (id: number | null) => void;
  loadScenario: (params: RelocationScenarioParams) => void;

  /** Save/delete are backed by adminProcedure server-side — hide the
   *  controls for non-admins instead of letting them hit an auth error. */
  isAdmin: boolean;

  saveIsPending: boolean;
  /** False with no budget profile: a scenario names one, so none can be saved. */
  canSave: boolean;
  deleteIsPending: boolean;

  /** Save-in-place: create new (when no selection) or update the selected scenario. */
  onSaveClick: () => void;
  /** Open the dialog to save-as a new scenario. */
  onSaveAsClick: () => void;
  /** Delete the currently selected scenario (with confirmation). */
  onDeleteClick: () => void;

  showSaveDialog: boolean;
  setShowSaveDialog: (show: boolean) => void;
  saveScenarioName: string;
  setSaveScenarioName: (name: string) => void;
  /** Submit the save dialog — invoked by Enter key or Save button. */
  onSaveDialogSubmit: () => void;
};

export function RelocationScenariosControls({
  scenarios,
  selectedScenarioId,
  setSelectedScenarioId,
  loadScenario,
  isAdmin,
  saveIsPending,
  canSave,
  deleteIsPending,
  onSaveClick,
  onSaveAsClick,
  onDeleteClick,
  showSaveDialog,
  setShowSaveDialog,
  saveScenarioName,
  setSaveScenarioName,
  onSaveDialogSubmit,
}: Props) {
  const id = useId();
  // An unreadable scenario keeps its row: it can be deleted, never updated.
  const selectedUnreadable =
    scenarios.find((s) => s.id === selectedScenarioId)?.params === null;
  return (
    <>
      {/* Scenario save/load controls */}
      <div className="mb-4 flex items-center gap-2 text-sm">
        <select
          aria-label="Saved scenario"
          className="min-w-[180px] rounded border px-2 py-1 text-sm"
          value={selectedScenarioId ?? ""}
          onChange={(e) => {
            const id = e.target.value ? Number(e.target.value) : null;
            setSelectedScenarioId(id);
            if (id) {
              const scenario = scenarios.find((s) => s.id === id);
              if (scenario?.params) loadScenario(scenario.params);
            }
          }}
        >
          <option value="">Unsaved</option>
          {scenarios.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        {isAdmin && (
          <>
            <Button
              size="sm"
              disabled={saveIsPending || !canSave || selectedUnreadable}
              onClick={onSaveClick}
            >
              {selectedScenarioId ? "Update" : "Save"}
            </Button>
            {selectedScenarioId && (
              <>
                <button
                  className="bg-surface-strong text-secondary hover:bg-surface-strong rounded px-3 py-1 text-sm disabled:opacity-50"
                  disabled={!canSave}
                  onClick={onSaveAsClick}
                >
                  Save As
                </button>
                <button
                  className="rounded bg-red-100 px-3 py-1 text-sm text-red-700 hover:bg-red-200 disabled:opacity-50"
                  disabled={deleteIsPending}
                  onClick={onDeleteClick}
                >
                  Delete
                </button>
              </>
            )}
          </>
        )}
      </div>
      {scenarios
        .filter((s) => s.params === null)
        .map((s) => (
          <p
            key={s.id}
            role="note"
            className="mb-2 rounded bg-amber-50 px-2 py-1.5 text-xs text-amber-600"
          >
            The saved scenario &quot;{s.name}&quot; can&apos;t be read by this
            version of Ledgr, so it can&apos;t be loaded. Update Ledgr, or
            delete it.
          </p>
        ))}
      {/* Save dialog */}
      {showSaveDialog && (
        <div className="bg-surface-sunken mb-4 flex items-center gap-2 rounded border p-3 text-sm">
          <label htmlFor={`${id}-name`} className="text-muted">
            Name:
          </label>
          <input
            id={`${id}-name`}
            type="text"
            className="flex-1 rounded border px-2 py-1 text-sm"
            placeholder="Scenario name"
            value={saveScenarioName}
            onChange={(e) => setSaveScenarioName(e.target.value)}
            autoFocus
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                saveScenarioName.trim() &&
                !saveIsPending &&
                canSave
              ) {
                onSaveDialogSubmit();
              }
              if (e.key === "Escape") setShowSaveDialog(false);
            }}
          />
          <Button
            size="sm"
            disabled={!saveScenarioName.trim() || saveIsPending || !canSave}
            onClick={onSaveDialogSubmit}
          >
            {saveIsPending ? "Saving..." : "Save"}
          </Button>
          <button
            className="text-muted hover:text-secondary px-2 py-1 text-sm"
            onClick={() => setShowSaveDialog(false)}
          >
            Cancel
          </button>
        </div>
      )}
    </>
  );
}
