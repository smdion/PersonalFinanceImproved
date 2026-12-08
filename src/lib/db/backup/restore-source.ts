/** A backup's or a version's tables brought to the current schema as their
 *  source wrote them: the converters read a jsonb string scalar from a
 *  PostgreSQL source as JSON text, as the live migration does (selectPg). */
import { isRow } from "../migrate/converter-rows";
import { transformBackupToCurrentSchema } from "./backup-transforms";
import { convertTimestampsFor } from "./restore-timestamps";
import { schemaColumnsOfType } from "./schema-columns";
import { isPostgres } from "../dialect";

/** Every jsonb column's name, by table. */
const JSONB_COLUMNS = new Map(
  [...schemaColumnsOfType((type) => type === "jsonb")].map(
    ([table, columns]) => [table, columns.map((c) => c.name)] as const,
  ),
);

/** Each string scalar in a jsonb column, in place, by `as`. */
function eachStringScalar(
  tables: Record<string, unknown[]>,
  as: (value: string, table: string, column: string) => string,
) {
  for (const [table, columns] of JSONB_COLUMNS)
    for (const row of tables[table] ?? []) {
      if (!isRow(row)) continue;
      for (const column of columns) {
        const value = row[column];
        if (typeof value === "string") row[column] = as(value, table, column);
      }
    }
}

/** transformBackupToCurrentSchema for a source dialect, its timestamps then
 *  in the form this install's dialect stores (restore-timestamps.ts).
 *  `madeAt` is when the backup was made: its export, or the saved version. */
export function transformFromSource(
  tables: Record<string, unknown[]>,
  versions: { from: string; to: string },
  sourceDialect: "postgres" | "sqlite" | undefined,
  madeAt: string | Date | undefined,
): ReturnType<typeof transformBackupToCurrentSchema> {
  const result = transformedFrom(tables, versions, sourceDialect, madeAt);
  convertTimestampsFor(result.tables, isPostgres() ? "postgres" : "sqlite");
  return result;
}

/** A PostgreSQL source's string scalars are JSON text while the steps run,
 *  and any one no converter rewrote is its string again after. */
function transformedFrom(
  tables: Record<string, unknown[]>,
  versions: { from: string; to: string },
  sourceDialect: "postgres" | "sqlite" | undefined,
  madeAt: string | Date | undefined,
): ReturnType<typeof transformBackupToCurrentSchema> {
  const { from, to } = versions;
  // A backup that names no dialect (a SQLite export, whose JSON is text)
  // is read as the converters always read it.
  if (sourceDialect !== "postgres")
    return transformBackupToCurrentSchema(tables, from, to, madeAt);
  const input: Record<string, unknown[]> = {};
  for (const [table, rows] of Object.entries(tables))
    input[table] = rows.map((r) =>
      typeof r === "object" && r !== null ? { ...r } : r,
    );
  const wrapped = new Set<string>();
  eachStringScalar(input, (value, table, column) => {
    const text = JSON.stringify(value);
    wrapped.add(`${table}.${column}\u0000${text}`);
    return text;
  });
  const result = transformBackupToCurrentSchema(input, from, to, madeAt);
  eachStringScalar(result.tables, (value, table, column) => {
    if (!wrapped.has(`${table}.${column}\u0000${value}`)) return value;
    const original: unknown = JSON.parse(value);
    return typeof original === "string" ? original : value;
  });
  return result;
}
