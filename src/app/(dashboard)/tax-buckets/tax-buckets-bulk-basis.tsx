import { useState } from "react";
import { isTaxFreeBucket, tracksRothBasis } from "@/lib/config/account-types";
import { AccountEntry, bucketTaxTypeLabel } from "./tax-buckets-account-row";
import { BulkBasisGroups, type BulkRow } from "./tax-buckets-bulk-groups";
import {
  basisEntryOf,
  enteredBasis,
  type BasisEntry,
} from "@/lib/pure/accounts/basis-entry";

/** A row as read (`loaded`, null when not stored yet) and as edited. */
type FormRow = BulkRow & { loaded: BasisEntry | null };

/** All Roth-basis-editable accounts in one screen — mirrors
 *  UpdatePerformanceForm's shape (grouped rows, one Save for everything). */
export function BulkRothBasisForm({
  accounts,
  onSave,
  isSaving,
  error,
}: {
  accounts: AccountEntry[];
  onSave: (
    entries: ({
      performanceAccountId: number;
      ownerPersonId: number;
      year: number;
    } & ReturnType<typeof enteredBasis>)[],
  ) => void;
  isSaving: boolean;
  error: string | null;
}) {
  const currentCalendarYear = new Date().getFullYear();
  const [rows, setRows] = useState<FormRow[]>(() =>
    accounts
      .filter(
        (
          a,
        ): a is AccountEntry & {
          performanceAccountId: number;
          ownerPersonId: number;
        } =>
          isTaxFreeBucket(a.taxType) &&
          tracksRothBasis(a.category) &&
          a.performanceAccountId != null &&
          a.ownerPersonId != null,
      )
      .map((a) => ({
        performanceAccountId: a.performanceAccountId,
        ownerPersonId: a.ownerPersonId,
        year: a.rothBasisMeta?.year ?? currentCalendarYear,
        displayName: a.displayName,
        ownerName: a.ownerName,
        taxTypeLabel: bucketTaxTypeLabel(a.category, a.taxType),
        ...basisEntryOf(a.rothBasisMeta),
        loaded: a.rothBasisMeta && basisEntryOf(a.rothBasisMeta),
        belowZero: a.rothBasisMeta?.belowZero,
      })),
  );

  const updateRow = (
    key: string,
    field: "contributionBasis" | "conversionBasis" | "latestConversionYear",
    value: string,
  ) => {
    setRows((prev) =>
      prev.map((r) =>
        `${r.performanceAccountId}-${r.ownerPersonId}` === key
          ? { ...r, [field]: value }
          : r,
      ),
    );
  };

  const groups = new Map<string, BulkRow[]>();
  for (const row of rows) {
    const key = row.ownerName ?? "Joint";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(row);
  }

  const handleSave = () => {
    onSave(
      rows.map((r) => ({
        performanceAccountId: r.performanceAccountId,
        ownerPersonId: r.ownerPersonId,
        year: r.year,
        ...enteredBasis(r.loaded, r),
      })),
    );
  };

  if (rows.length === 0) {
    return (
      <p className="text-muted text-sm">
        No Roth accounts to update yet — link a Roth IRA or 401k/403b Roth
        sub-account first.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <BulkBasisGroups groups={groups} updateRow={updateRow} />

      <div className="flex items-center gap-3 pt-2">
        <div className="flex-1" />
        <button
          type="button"
          onClick={handleSave}
          disabled={isSaving}
          className="bg-primary rounded px-4 py-1.5 text-sm text-white disabled:opacity-50"
        >
          {isSaving ? "Saving..." : "Save all"}
        </button>
      </div>
      {error && <p className="text-sm text-red-600">Error: {error}</p>}
    </div>
  );
}
