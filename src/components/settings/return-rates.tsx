"use client";

/**
 * Settings tab for the age-based return rate table. The engine treats rows as sparse breakpoints
 * (`resolveReturnRateForAge` uses the closest age at or below), so each row shows the age range
 * it covers, plus a glide-path bar.
 */
import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useUser, isAdmin } from "@/lib/context/user-context";
import { InlineEdit } from "@/components/ui/inline-edit";
import { Button } from "@/components/ui/button";
import { SettingsQueryBoundary, queryPending } from "./settings-query-boundary";
import { formatPercent } from "@/lib/utils/format";
import { RATE_8_6, percentForForm, rateToStore } from "@/lib/utils/match-rate";
import { returnRateAtAge } from "@/lib/pure/simulation/return-rate-breakpoints";
/** Display-only cap for the glide-path bar and the last breakpoint's
 *  open-ended range label — the engine itself has no upper bound, a
 *  breakpoint's rate just keeps applying past this. */
const DISPLAY_AGE_CAP = 100;

/** Blue saturation scales with the rate on the glide-path bar; a display aid, not a status
 *  color. */
function barColorForRate(rate: number, minRate: number, maxRate: number) {
  if (maxRate === minRate) return "bg-blue-500";
  const t = (rate - minRate) / (maxRate - minRate);
  if (t < 0.2) return "bg-blue-300";
  if (t < 0.4) return "bg-blue-400";
  if (t < 0.6) return "bg-blue-500";
  if (t < 0.8) return "bg-blue-600";
  return "bg-blue-700";
}

export function ReturnRatesSettings() {
  const user = useUser();
  const admin = isAdmin(user);
  const utils = trpc.useUtils();
  const query = trpc.retirement.returnRates.list.useQuery();
  const upsertMut = trpc.retirement.returnRates.upsert.useMutation({
    onSuccess: () => utils.retirement.returnRates.list.invalidate(),
  });
  const deleteMut = trpc.retirement.returnRates.delete.useMutation({
    onSuccess: () => utils.retirement.returnRates.list.invalidate(),
  });

  const [showAddRow, setShowAddRow] = useState(false);
  const [newAge, setNewAge] = useState("");
  const [newRate, setNewRate] = useState("");
  const [addNote, setAddNote] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  if (queryPending(query)) return <SettingsQueryBoundary query={query} />;

  const rows = [...(query.data ?? [])].sort((a, b) => a.age - b.age);

  const handleSaveRate = (age: number, rawPercent: string) => {
    const pct = parseFloat(rawPercent);
    if (isNaN(pct)) return;
    upsertMut.mutate({ age, rateOfReturn: rateToStore(rawPercent, RATE_8_6) });
  };

  const handleAddRow = () => {
    const age = parseInt(newAge);
    const pct = parseFloat(newRate);
    if (isNaN(age) || age < 0 || age > 120) return;
    if (isNaN(pct)) return;
    // Check for duplicate age
    if (rows.some((r) => r.age === age)) return;
    // Same rate as the breakpoint already in effect there: nothing to add
    // (the server would merge it straight back).
    const inEffect = returnRateAtAge(
      rows.map((r) => [r.age, Number(r.rateOfReturn)] as const),
      age,
    );
    if (inEffect !== null && Math.abs(inEffect - pct / 100) < 5e-7) {
      setAddNote(
        `Age ${age} already gets ${formatPercent(inEffect, 2)} — nothing to add.`,
      );
      return;
    }
    setAddNote(null);
    upsertMut.mutate(
      { age, rateOfReturn: rateToStore(newRate, RATE_8_6) },
      {
        onSuccess: () => {
          setShowAddRow(false);
          setNewAge("");
          setNewRate("");
        },
      },
    );
  };

  const handleDelete = (id: number) => {
    deleteMut.mutate({ id }, { onSuccess: () => setConfirmDeleteId(null) });
  };

  // Each breakpoint's effective range runs to just before the next one
  // (or the display cap for the last, open-ended breakpoint) — this is
  // the piece the old flat table never showed.
  const ranges = rows.map((row, i) => {
    const next = rows[i + 1];
    const endAge = next ? next.age - 1 : null;
    return { ...row, rate: Number(row.rateOfReturn), endAge };
  });
  const rates = ranges.map((r) => r.rate);
  const minRate = rates.length ? Math.min(...rates) : 0;
  const maxRate = rates.length ? Math.max(...rates) : 0;
  const barStartAge = rows[0]?.age ?? 0;
  const barSpan = Math.max(1, DISPLAY_AGE_CAP - barStartAge);

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-semibold">Return Rate Table</h2>
        {admin && (
          <button
            onClick={() => {
              setShowAddRow(!showAddRow);
              setNewAge("");
              setNewRate("");
            }}
            className="rounded-full border border-blue-200 px-2 py-1 text-sm text-blue-600 transition-colors hover:bg-blue-50 hover:text-blue-800"
          >
            + Age
          </button>
        )}
      </div>

      {/* Add row dialog */}
      {showAddRow && (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 p-3">
          <div className="flex items-center gap-3">
            <label className="text-secondary text-sm">
              Age:
              <input
                type="number"
                value={newAge}
                onChange={(e) => setNewAge(e.target.value)}
                className="ml-2 w-20 rounded border px-2 py-1 text-sm"
                min={0}
                max={120}
              />
            </label>
            <label className="text-secondary text-sm">
              Rate (%):
              <input
                type="number"
                value={newRate}
                onChange={(e) => setNewRate(e.target.value)}
                className="ml-2 w-24 rounded border px-2 py-1 text-sm"
                step="0.1"
              />
            </label>
            <Button
              variant="primary"
              size="sm"
              onClick={handleAddRow}
              disabled={upsertMut.isPending}
            >
              Add
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setShowAddRow(false);
                setNewAge("");
                setNewRate("");
              }}
            >
              Cancel
            </Button>
          </div>
          {addNote && <p className="text-muted mt-2 text-xs">{addNote}</p>}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-muted text-sm">No return rates configured.</p>
      ) : (
        <>
          {/* Glide-path bar — one proportionally-sized segment per
              breakpoint, so the whole age->rate shape is visible at a
              glance instead of implied by a bare list. */}
          <div className="mb-4 overflow-hidden rounded-lg border">
            <div className="flex h-8 w-full">
              {ranges.map((r) => {
                const span = (r.endAge ?? DISPLAY_AGE_CAP) - r.age + 1;
                const widthPercent = (span / barSpan) * 100;
                return (
                  <div
                    key={r.id}
                    className={`text-caption flex items-center justify-center font-medium text-white ${barColorForRate(r.rate, minRate, maxRate)}`}
                    style={{ width: `${widthPercent}%` }}
                    title={`Age ${r.age}${r.endAge ? `–${r.endAge}` : "+"}: ${formatPercent(r.rate, 1)}`}
                  >
                    {widthPercent > 8 ? formatPercent(r.rate, 1) : ""}
                  </div>
                );
              })}
            </div>
            <div className="text-caption text-faint bg-surface-sunken flex justify-between px-2 py-1">
              <span>Age {barStartAge}</span>
              <span>Age {DISPLAY_AGE_CAP}+</span>
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-surface-sunken border-b">
                  <th className="text-secondary px-4 py-2 text-left font-medium">
                    Age Range
                  </th>
                  <th className="text-secondary px-4 py-2 text-right font-medium">
                    Return Rate (%)
                  </th>
                  {admin && (
                    <th className="text-secondary w-20 px-4 py-2 text-right font-medium">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {ranges.map((row) => (
                  <tr key={row.id} className="border-subtle border-t">
                    <td className="text-primary px-4 py-1.5">
                      {row.endAge === null
                        ? `${row.age}+`
                        : row.endAge === row.age
                          ? `${row.age}`
                          : `${row.age}–${row.endAge}`}
                    </td>
                    <td className="px-4 py-1.5 text-right">
                      <InlineEdit
                        value={percentForForm(row.rate, RATE_8_6)}
                        onSave={(v) => handleSaveRate(row.age, v)}
                        formatDisplay={(v) => formatPercent(Number(v) / 100, 2)}
                        parseInput={(v) => v.replace(/[^0-9.]/g, "")}
                        type="number"
                        className="font-medium"
                        isEditable={admin}
                      />
                    </td>
                    {admin && (
                      <td className="px-4 py-1.5 text-right">
                        {confirmDeleteId === row.id ? (
                          <span className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => handleDelete(row.id)}
                              className="text-xs font-medium text-red-600 hover:text-red-800"
                            >
                              Confirm
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-muted hover:text-secondary text-xs"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(row.id)}
                            className="text-xs text-red-500 hover:text-red-700"
                          >
                            Delete
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="text-faint mt-4 text-xs">
        Each row is a breakpoint, not a fixed single-age rate — its rate applies
        to every age from there up until the next breakpoint (the Age Range
        column). A row with the same rate as the one before it is merged into
        it. Click any rate to edit; enter 7 for 7%.
      </p>
    </div>
  );
}
