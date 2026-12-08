/** The Retirement budget tag, live and on restore: the three app settings the
 *  Retirement page sent as the Retirement budget go onto every Retirement
 *  Profile, read as the page wrote them, and the settings are deleted. */
// No import from migration-converters.ts, which registers this one.
import { roundToCents } from "../../utils/math";
import { storedInteger } from "../../utils/stored-integer";
import { parsedJson, type Row } from "./converter-rows";
import type { RowDelete, RowUpdate } from "./converter-writes";
import { rowsOf } from "./v0112-retirement-one-source";

/** The Retirement budget tag. */
export const RETIREMENT_BUDGET_TAG = "0030_v0112_retirement_budget";

/** The app settings keys, in the order of the profile's columns. */
export const RETIREMENT_BUDGET_KEYS = [
  "retirement_dec_budget_profile_id",
  "retirement_decumulation_budget_column",
  "retirement_dec_expense_override",
] as const;

/** Plain decimal text with surrounding spaces; the bound refuses a negative. */
const PLAIN_DECIMAL = /^\s*-?(\d+\.?\d*|\.\d+)\s*$/;

/** The typed amount: nothing for an absent or empty value, else a number or
 *  plain decimal text, to the cent, from 0 to what numeric(14,2) holds. A typed
 *  $0 is a typed amount; anything else is unreadable. */
function typedAmount(value: unknown): number | null | undefined {
  if (value == null || value === "") return null;
  const amount =
    typeof value === "number"
      ? value
      : typeof value === "string" && PLAIN_DECIMAL.test(value)
        ? Number(value)
        : Number.NaN;
  const cents = roundToCents(amount);
  return cents >= 0 && cents < 1e12 ? cents : undefined;
}

/** The most retirement_budget_column (int4) holds. */
const INT4_MAX = 2_147_483_647;

/** The profile's three columns from the settings, and what was left out. */
function retirementBudgetColumns(
  settings: readonly Row[],
  budgetIds: Set<number>,
) {
  const [profileKey, columnKey, amountKey] = RETIREMENT_BUDGET_KEYS;
  // SQLite returns JSON text, PostgreSQL and a backup the value: only a JSON
  // string's or null's text is parsed, so digit text reads as the page wrote it.
  const read = (key: string) => {
    const stored = settings.find((s) => s["key"] === key)?.["value"];
    return stored === "null" ||
      (typeof stored === "string" && stored.startsWith('"'))
      ? parsedJson(stored)
      : stored;
  };
  const left: string[] = [];
  const storedId = read(profileKey);
  const id = storedInteger(storedId, null);
  // A column indexes its own profile: a pick of a profile Ledgr can't find
  // (unreadable or deleted) reads today's Budget.
  const unreadable = storedId != null && id === null;
  const gone = unreadable || (id !== null && !budgetIds.has(id));
  if (unreadable)
    left.push(
      "a Budget Profile id that isn't a whole number, and its column (today's Budget)",
    );
  else if (gone)
    left.push(
      "a Budget Profile that no longer exists, and its column (today's Budget)",
    );
  const column = gone ? null : storedInteger(read(columnKey), null);
  if (column !== null && column < 0) left.push("a column below 0");
  if (column !== null && column > INT4_MAX)
    left.push("a column past what an integer column holds");
  const amount = typedAmount(read(amountKey));
  if (amount === undefined) left.push("an amount that isn't a number");
  return {
    set: {
      retirement_budget_profile_id: id !== null && !gone ? id : null,
      retirement_budget_column:
        column !== null && column >= 0 && column <= INT4_MAX ? column : null,
      retirement_budget_amount: amount == null ? null : amount.toFixed(2),
    },
    left,
  };
}

// Gated on the settings: after it runs they are gone, so a replay writes nothing.
export const RETIREMENT_BUDGET_CONVERTER = {
  tables: ["app_settings", "budget_profiles", "retirement_profiles"],
  runs: "afterSql",
  rowCounts: { shrinks: ["app_settings"] },
  convert: (
    tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  ) => {
    const keys: readonly unknown[] = RETIREMENT_BUDGET_KEYS;
    const settings = rowsOf(tables, "app_settings").filter((s) =>
      keys.includes(s["key"]),
    );
    if (settings.length === 0) return { updates: [], notes: [] };
    const budgetIds = new Set(
      rowsOf(tables, "budget_profiles").map((p) => Number(p["id"])),
    );
    const { set, left } = retirementBudgetColumns(settings, budgetIds);
    const profiles = rowsOf(tables, "retirement_profiles");
    const updates: RowUpdate[] = Object.values(set).some((v) => v !== null)
      ? profiles.map((p) => ({
          table: "retirement_profiles",
          id: Number(p["id"]),
          set,
        }))
      : [];
    const deletes: RowDelete[] = settings.map((s) => ({
      table: "app_settings",
      id: Number(s["id"]),
    }));
    return {
      updates,
      deletes,
      notes: [
        `${updates.length} Retirement profiles take the Retirement budget from ${settings.length} app settings, which are deleted`,
        ...left.map((l) => `Retirement budget setting left out: ${l}`),
        ...(profiles.length === 0
          ? ["no Retirement profile holds the Retirement budget settings"]
          : []),
      ],
    };
  },
} as const;
