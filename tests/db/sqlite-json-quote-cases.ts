/**
 * Invented rows for the JSON-quote tag's tests: each column kind holding text that isn't JSON
 * (a setting's value, a change-log value, an object column), and values it leaves alone
 * (JSON text, bare text that is valid JSON, null). Stored as SQLite holds them: JSON as text.
 */
export { SQLITE_JSON_QUOTE_TAG as TAG } from "@/lib/db/migrate/v0113-sqlite-json-quote";

/** app_settings rows: `before` is the stored text, `after` the text the tag leaves. */
export const SETTINGS = [
  {
    id: 901,
    key: "invented_bare",
    before: "plain words",
    after: '"plain words"',
  },
  { id: 902, key: "invented_empty", before: "", after: '""' },
  { id: 903, key: "invented_quoted", before: '"quoted"', after: '"quoted"' },
  { id: 904, key: "invented_number", before: "123", after: "123" },
  { id: 905, key: "invented_true", before: "true", after: "true" },
  { id: 906, key: "invented_object", before: '{"a":1}', after: '{"a":1}' },
];

/** change_log rows: both value columns, one bare and one null or JSON. */
export const CHANGES = [
  {
    id: 901,
    old: { before: "fixed_monthly", after: '"fixed_monthly"' },
    new: { before: null, after: null },
  },
  {
    id: 902,
    old: { before: '"kept"', after: '"kept"' },
    new: { before: "percent_of_salary", after: '"percent_of_salary"' },
  },
];

/** budget_profiles rows: an object column (column_labels) holding bare text. */
export const PROFILES = [
  { id: 901, name: "Invented bare", before: "Monthly", after: '"Monthly"' },
  { id: 902, name: "Invented array", before: '["A","B"]', after: '["A","B"]' },
];

/** The three tables as a SQLite backup or database holds them, before the tag. */
export function storedBefore(): Record<string, Record<string, unknown>[]> {
  return {
    app_settings: SETTINGS.map((s) => ({
      id: s.id,
      key: s.key,
      value: s.before,
    })),
    change_log: CHANGES.map((c) => ({
      id: c.id,
      table_name: "invented",
      record_id: c.id,
      field_name: "invented",
      changed_by: "invented",
      old_value: c.old.before,
      new_value: c.new.before,
    })),
    budget_profiles: PROFILES.map((p) => ({
      id: p.id,
      name: p.name,
      column_labels: p.before,
    })),
  };
}

/** Each table's JSON columns after the tag, by id. */
export const AFTER = {
  app_settings: SETTINGS.map((s) => ({ id: s.id, value: s.after })),
  change_log: CHANGES.map((c) => ({
    id: c.id,
    old_value: c.old.after,
    new_value: c.new.after,
  })),
  budget_profiles: PROFILES.map((p) => ({
    id: p.id,
    column_labels: p.after,
  })),
};
