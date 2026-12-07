/** The JSON-quote tag, live and on restore: a JSON column's text that isn't JSON (a string an
 *  older import stored unquoted on SQLite) becomes that string as JSON text. PostgreSQL finds
 *  nothing: jsonb holds only JSON. A saved version's copied rows convert when it is restored. */
// No import from migration-converters.ts, which registers this one.
import { isRow, parsedJson, type Update } from "./converter-rows";

/** The JSON-quote tag. */
export const SQLITE_JSON_QUOTE_TAG = "0034_v0113_sqlite_json_quote";

/** Every JSON column at this tag, by table. Frozen here, never read from the live schema. */
export const JSON_COLUMNS_AT_TAG: Readonly<Record<string, readonly string[]>> =
  {
    account_performance: ["estimated_fields", "accepted_checks"],
    api_connections: ["config", "account_mappings", "skipped_category_ids"],
    app_settings: ["value"],
    budget_api_cache: ["data"],
    budget_items: ["amounts"],
    budget_profiles: ["column_labels", "column_months"],
    change_log: ["old_value", "new_value"],
    contribution_profiles: ["contribution_active_fields"],
    fpl_by_household: ["amounts"],
    irmaa_brackets: ["brackets"],
    ltcg_brackets: ["brackets"],
    net_worth_annual: ["portfolio_by_tax_location"],
    projection_cache: ["result"],
    projection_overrides: ["overrides"],
    relocation_scenarios: ["params"],
    retirement_settings: ["withdrawal_order", "withdrawal_splits"],
    salary_profiles: ["salaries"],
    securities: ["standin_preview"],
    state_version_tables: ["data"],
    tax_brackets: ["brackets"],
  };

/** Text that isn't JSON; anything else (a parsed value, JSON text, null) is left. */
const isBareText = (value: unknown): value is string =>
  typeof value === "string" && parsedJson(value) === undefined;

// One gate, text that isn't JSON; its rewrite is JSON, so a replay writes nothing.
export const SQLITE_JSON_QUOTE_CONVERTER = {
  tables: Object.keys(JSON_COLUMNS_AT_TAG),
  runs: "afterSql",
  convert: (
    tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  ) => {
    const updates: Update[] = [];
    for (const [table, columns] of Object.entries(JSON_COLUMNS_AT_TAG))
      for (const row of (tables[table] ?? []).filter(isRow)) {
        const set: Record<string, string> = {};
        for (const column of columns) {
          const value = row[column];
          if (isBareText(value)) set[column] = JSON.stringify(value);
        }
        if (Object.keys(set).length > 0)
          updates.push({ table, id: Number(row["id"]), set });
      }
    const tableCount = new Set(updates.map((u) => u.table)).size;
    return {
      updates,
      notes: [
        `${updates.length} rows in ${tableCount} tables had JSON text that isn't JSON, now quoted`,
      ],
    };
  },
} as const;
