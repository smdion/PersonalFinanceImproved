/** How the converter runner reads PostgreSQL rows and checks a delete's
 *  references there (migration-converters.ts's runConverterPg). */
import {
  quoted,
  referencedError,
  type Reference,
  type RowDelete,
} from "./converter-writes";

export type PgClient = {
  query: (
    sql: string,
    params?: unknown[],
  ) => Promise<{
    rows: Record<string, unknown>[];
    rowCount?: number | null;
    fields?: readonly { name: string; dataTypeID: number }[];
  }>;
};

/** json and jsonb type ids. */
const PG_JSON_TYPES = new Set([114, 3802]);
/** date and timestamptz type ids (the schema has no zoneless timestamp). */
const PG_DATE = 1082;
const PG_TIMESTAMPTZ = 1184;

/** A date node-pg parsed at local midnight, as SQLite's "YYYY-MM-DD". */
const dateText = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");

/** A table's rows as a converter reads them: a json string scalar becomes
 *  its JSON text (it can't pass for SQLite's object text), a date its
 *  "YYYY-MM-DD" text and a timestamp ISO text, never a Date. */
export async function selectPg(client: PgClient, table: string) {
  const { rows, fields = [] } = await client.query(
    `SELECT * FROM ${quoted(table)}`,
  );
  return rows.map((row) => {
    const out = { ...row };
    for (const { name, dataTypeID: type } of fields) {
      const v = out[name];
      if (PG_JSON_TYPES.has(type) && typeof v === "string")
        out[name] = JSON.stringify(v);
      else if (v instanceof Date && type === PG_DATE) out[name] = dateText(v);
      else if (v instanceof Date && type === PG_TIMESTAMPTZ)
        out[name] = v.toISOString();
    }
    return out;
  });
}

/** The foreign keys into a table, as the DELETE resolves its name; the
 *  child as `regclass` text, quoted where it needs to be. */
const PG_REFERENCES = `SELECT c.conrelid::regclass::text AS child, a.attname AS "column"
  FROM pg_constraint c
  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
  WHERE c.contype = 'f' AND c.confrelid = to_regclass($1)`;

export async function refuseReferencedPg(client: PgClient, d: RowDelete) {
  const { rows } = await client.query(PG_REFERENCES, [d.table]);
  for (const r of rows) {
    const ref: Reference = {
      child: String(r["child"]),
      column: String(r["column"]),
      parent: d.table,
    };
    const found = await client.query(
      `SELECT 1 FROM ${ref.child} WHERE ${quoted(ref.column)} = $1 LIMIT 1`,
      [d.id],
    );
    if (found.rows.length > 0) throw referencedError(d, ref);
  }
}
