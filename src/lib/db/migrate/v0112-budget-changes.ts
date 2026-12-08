/** The budget changes tag, live and on restore: each year's budget change,
 *  stored per person, is copied onto every Retirement Profile with its amount
 *  unchanged. The per-person rows stay where they are, unread. */
// No import from migration-converters.ts, which registers this one.
import { storedInteger } from "../../utils/stored-integer";
import type { Row } from "./converter-rows";
import type { RowInsert } from "./converter-writes";
import { primaryPersonId, rowsOf } from "./v0112-retirement-one-source";

/** The budget changes tag. */
export const BUDGET_CHANGES_TAG = "0031_v0112_budget_changes";

/** The app setting the copy writes: once it exists, the old rows are never
 *  copied again (a profile's changes deleted later stay deleted). */
export const BUDGET_CHANGES_COPIED_KEY = "retirement_budget_changes_copied";

const OLD = "retirement_budget_overrides";
const NEW = "retirement_budget_changes";

/** Each year's row to copy: the primary person's, else the lowest person
 *  id's; and how many years had more than one person's row. */
function rowPerYear(rows: readonly Row[], primaryId: unknown) {
  const byYear = new Map<number, Row[]>();
  for (const r of rows) {
    const year = storedInteger(r["projection_year"], null)!;
    byYear.set(year, [...(byYear.get(year) ?? []), r]);
  }
  let collisions = 0;
  const picked: { year: number; row: Row }[] = [];
  for (const [year, yearRows] of byYear) {
    if (yearRows.length > 1) collisions++;
    const byPerson = [...yearRows].sort(
      (a, b) => Number(a["person_id"]) - Number(b["person_id"]),
    );
    const row =
      byPerson.find((r) => Number(r["person_id"]) === Number(primaryId)) ??
      byPerson[0]!;
    picked.push({ year, row });
  }
  return { picked: picked.sort((a, b) => a.year - b.year), collisions };
}

// Gated on a missing row: the copy writes the marker setting, so a replay or
// a restore of a backup made after it copies nothing. No old row, no marker.
export const BUDGET_CHANGES_CONVERTER = {
  tables: ["app_settings", "people", "retirement_profiles", OLD],
  runs: "afterSql",
  rowCounts: { grows: [NEW, "app_settings"] },
  convert: (
    tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  ) => {
    const old = rowsOf(tables, OLD);
    const copied = rowsOf(tables, "app_settings").some(
      (s) => s["key"] === BUDGET_CHANGES_COPIED_KEY,
    );
    if (old.length === 0 || copied) return { updates: [], notes: [] };
    const readable = old.filter(
      (r) =>
        storedInteger(r["projection_year"], null) !== null &&
        r["override_monthly_budget"] != null,
    );
    const profiles = rowsOf(tables, "retirement_profiles")
      .map((p) => Number(p["id"]))
      .sort((a, b) => a - b);
    const { picked, collisions } = rowPerYear(
      readable,
      primaryPersonId(rowsOf(tables, "people")),
    );
    const inserts: RowInsert[] = profiles.flatMap((profileId) =>
      picked.map(({ year, row }) => ({
        table: NEW,
        row: {
          profile_id: profileId,
          projection_year: year,
          override_monthly_budget: row["override_monthly_budget"],
          notes: row["notes"] ?? null,
          created_by: row["created_by"] ?? null,
          updated_by: row["updated_by"] ?? null,
        },
      })),
    );
    inserts.push({
      table: "app_settings",
      row: {
        key: BUDGET_CHANGES_COPIED_KEY,
        value: { tag: BUDGET_CHANGES_TAG },
      },
    });
    const notCopied =
      profiles.length === 0 ? old.length : old.length - picked.length;
    return {
      updates: [],
      inserts,
      notes: [
        `budget changes copied: ${inserts.length - 1} (${picked.length} years onto each of ${profiles.length} Retirement profiles)`,
        `years with more than one person's budget change: ${collisions} (the primary person's, else the lowest person id's, is copied)`,
        `budget changes left in ${OLD}, unread: ${old.length} (not copied: ${notCopied}, of them without a readable year or amount: ${old.length - readable.length})`,
      ],
    };
  },
} as const;
