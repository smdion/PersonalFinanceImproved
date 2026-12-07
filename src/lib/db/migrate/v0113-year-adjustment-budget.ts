/** The year-adjustment-budget tag, live and on restore: each relocation year adjustment that
 *  names a Budget Profile holds it and its column as one `budget` value. */
// No import from migration-converters.ts, which registers this one.
import { isRow, jsonObject, type Update } from "./converter-rows";
import { withGroupedBudget } from "../shapes/year-adjustment-budget-entry";

/** The year-adjustment-budget tag. */
export const YEAR_ADJUSTMENT_BUDGET_TAG = "0033_v0113_year_adjustment_budget";

const TABLE = "relocation_scenarios";

/** True for an entry the map grouped with no column. */
const groupedWithNoColumn = (entry: unknown) =>
  isRow(entry) && isRow(entry["budget"]) && entry["budget"]["column"] === null;

// Gated on structure (an entry with the key profileId and no budget); the
// entry it writes has no profileId, so a replay finds nothing. Params that
// aren't an object, or hold no array of adjustments, stay as stored.
export const YEAR_ADJUSTMENT_BUDGET_CONVERTER = {
  tables: [TABLE],
  runs: "afterSql",
  convert: (
    tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  ) => {
    const updates: Update[] = [];
    let converted = 0;
    let noColumn = 0;
    for (const row of (tables[TABLE] ?? []).filter(isRow)) {
      const params = jsonObject(row["params"]);
      const adjustments = params?.["yearAdjustments"];
      if (!params || !Array.isArray(adjustments)) continue;
      const next = adjustments.map(withGroupedBudget);
      const changed = next.filter((entry, i) => entry !== adjustments[i]);
      if (changed.length === 0) continue;
      converted += changed.length;
      noColumn += changed.filter(groupedWithNoColumn).length;
      const written = { ...params, yearAdjustments: next };
      updates.push({
        table: TABLE,
        id: Number(row["id"]),
        // Written in the form read: JSON text stays text.
        set: {
          params:
            typeof row["params"] === "string"
              ? JSON.stringify(written)
              : written,
        },
      });
    }
    return {
      updates,
      notes: [
        `year adjustments given one budget value: ${converted} (of them with no column: ${noColumn}) in ${updates.length} relocation scenarios`,
      ],
    };
  },
} as const;
