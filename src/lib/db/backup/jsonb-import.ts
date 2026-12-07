import type { BackupDialect } from "./backup-dialect";

/**
 * Encodes an exported jsonb value for a PG `::jsonb` insert: a SQLite export's value is already
 * JSON text (sent as-is); a PG export's is parsed, even a bare string scalar, so it's stringified.
 * No DB imports, so it unit-tests without a DB.
 */
export function encodeJsonbForPgImport(
  val: unknown,
  sourceDialect: BackupDialect,
): string {
  if (sourceDialect === "sqlite") {
    return typeof val === "string" ? val : JSON.stringify(val);
  }
  return JSON.stringify(val);
}
