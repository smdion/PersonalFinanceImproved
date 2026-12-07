/**
 * SQL helpers for operations that differ between PostgreSQL and SQLite;
 * isPostgres() picks the branch at call time.
 */

import { sql, getTableColumns, type Column } from "drizzle-orm";
import { isPostgres } from "./dialect";
import { VERSION_TABLES } from "./backup/version-tables";
import * as pgSchema from "./schema-pg";
import * as sqliteSchema from "./schema-sqlite";

// ---------------------------------------------------------------------------
// Raw SQL: SQLite has no `.execute()`, so raw SQL always goes through these.
// ---------------------------------------------------------------------------

type RawQuery = ReturnType<typeof sql.raw> | ReturnType<typeof sql>;
type PgLike = { execute: (q: RawQuery) => Promise<{ rows: unknown[] }> };
type SqliteLike = {
  all: (q: RawQuery) => unknown[];
  run: (q: RawQuery) => unknown;
};

/** Run a raw SQL query and return its rows, across PG/SQLite dialects. */
export async function queryRaw<T = Record<string, unknown>>(
  db: PgLike | SqliteLike,
  query: RawQuery,
): Promise<T[]> {
  if (isPostgres()) {
    const result = await (db as PgLike).execute(query);
    return result.rows as T[];
  }
  return (db as SqliteLike).all(query) as T[];
}

/**
 * The count from a `count(*)` query's rows. Without a GROUP BY, `count(*)`
 * always returns exactly one row (PostgreSQL sends it as bigint text, SQLite
 * as a number), so no row is a broken query and throws.
 */
export function countRows(rows: readonly { count: string | number }[]): number {
  const [row] = rows;
  if (row === undefined) throw new Error("count(*) returned no row");
  return Number(row.count);
}

/** Run a raw SQL statement with no rows needed back, across PG/SQLite dialects. */
export async function execRaw(
  db: PgLike | SqliteLike,
  query: RawQuery,
): Promise<void> {
  if (isPostgres()) {
    await (db as PgLike).execute(query);
  } else {
    (db as SqliteLike).run(query);
  }
}

/** A column's value in the row an upsert proposed (`excluded.<column>`), alike on both dialects. */
export function excluded(column: Column) {
  return sql`excluded.${sql.identifier(column.name)}`;
}

/** The sum of a money column (whole cents), exact on both dialects: summed in
 *  cents, as SQLite's sum() reads decimal text as floats. Null with no rows. */
export function moneySum(column: Column) {
  return sql<string | number | null>`sum(round(${column} * 100)) / 100.0`;
}

// ---------------------------------------------------------------------------
// Table introspection
// ---------------------------------------------------------------------------

/** SQL to check if a table exists in the current database. */
export function tableExistsSQL(tableName: string) {
  if (isPostgres()) {
    return sql`SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = ${tableName}
    ) AS has_tables`;
  }
  return sql`SELECT EXISTS (
    SELECT 1 FROM sqlite_master
    WHERE type = 'table' AND name = ${tableName}
  ) AS has_tables`;
}

/** SQL to list all user tables. */
export function listTablesSQL() {
  if (isPostgres()) {
    return sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
  }
  return sql`SELECT name AS tablename FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '__drizzle%' ORDER BY name`;
}

// ---------------------------------------------------------------------------
// TRUNCATE
// ---------------------------------------------------------------------------

/** PG: takes now the lock `truncateTables` takes, so rows read before the truncate stay
 *  current: no writer runs in between. SQLite: the open transaction already holds them. */
export async function lockTablesForTruncate(
  db: PgLike | SqliteLike,
  tableNames: string[],
) {
  if (!isPostgres()) return;
  const quoted = tableNames.map((t) => `"${t}"`).join(", ");
  await execRaw(db, sql.raw(`LOCK TABLE ${quoted} IN ACCESS EXCLUSIVE MODE`));
}

/** Truncate multiple tables. PG: TRUNCATE CASCADE. SQLite: DELETE FROM each in reverse tier order. */
export async function truncateTables(
  db: PgLike | SqliteLike,
  tableNames: string[],
) {
  if (isPostgres()) {
    const quoted = tableNames.map((t) => `"${t}"`).join(", ");
    await execRaw(db, sql.raw(`TRUNCATE ${quoted} CASCADE`));
  } else {
    // SQLite: delete in reverse tier order (children first) to respect FK constraints.
    // PRAGMA foreign_keys cannot be changed inside a transaction, so we rely on ordering.
    const knownNames = new Set(VERSION_TABLES.map((t) => t.name));
    const reversed = [...VERSION_TABLES]
      .filter((t) => tableNames.includes(t.name))
      .sort((a, b) => b.tier - a.tier);
    for (const t of reversed) {
      await execRaw(db, sql.raw(`DELETE FROM "${t.name}"`));
    }
    // Tables outside VERSION_TABLES (e.g. change_log, budget_api_cache) have no
    // FK tier: delete them last, after every tiered table.
    const untracked = tableNames.filter((name) => !knownNames.has(name));
    for (const name of untracked) {
      await execRaw(db, sql.raw(`DELETE FROM "${name}"`));
    }
  }
}

// ---------------------------------------------------------------------------
// Serial sequence reset
// ---------------------------------------------------------------------------

/** Reset auto-increment counters after bulk insert. No-op on SQLite (automatic). */
export async function resetSequences(
  db: PgLike | SqliteLike,
  tableNames: string[],
) {
  if (!isPostgres()) return; // SQLite handles autoincrement automatically
  for (const tableName of tablesWithIdColumn(tableNames)) {
    await execRaw(
      db,
      sql.raw(
        `SELECT setval(pg_get_serial_sequence('"${tableName}"', 'id'), COALESCE((SELECT MAX(id) FROM "${tableName}"), 0) + 1, false)`,
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Column name validation (prevents SQL injection in backup import/restore)
// ---------------------------------------------------------------------------

/** Cache of valid SQL column names per table, derived from the drizzle schema. */
let _validColumnsCache: Map<string, Set<string>> | null = null;

function buildValidColumnsCache(): Map<string, Set<string>> {
  if (_validColumnsCache) return _validColumnsCache;
  const schema = isPostgres() ? pgSchema : sqliteSchema;
  const cache = new Map<string, Set<string>>();
  for (const value of Object.values(schema)) {
    // Drizzle table objects have a Symbol that getTableColumns can read
    try {
      const cols = getTableColumns(
        value as Parameters<typeof getTableColumns>[0],
      );
      // The schema module exports enums and relations too: not every value
      // is a table, whatever the cast says.
      if (cols && typeof cols === "object") {
        const firstCol = Object.values(cols)[0];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Drizzle column objects are not publicly typed; `any` is needed to access the internal `.table[Symbol.for("drizzle:Name")]` property
        const tableName = (firstCol as any)?.table?.[
          Symbol.for("drizzle:Name")
        ];
        if (tableName && typeof tableName === "string") {
          cache.set(
            tableName,
            new Set(
              Object.values(cols).map(
                (c: unknown) => (c as { name: string }).name,
              ),
            ),
          );
        }
      }
    } catch {
      // Not a table object — skip
    }
  }
  _validColumnsCache = cache;
  return cache;
}

/**
 * The tables (of `tableNames`) keyed by an auto-numbered `id` — the ones
 * whose sequence needs resetting after a bulk insert. A table keyed by
 * something else (e.g. asset_class_buckets, keyed by bucket) has none.
 */
export function tablesWithIdColumn(tableNames: readonly string[]): string[] {
  const cache = buildValidColumnsCache();
  return tableNames.filter((t) => cache.get(t)?.has("id"));
}

/**
 * Validate that all column names from external data are real columns in the schema.
 * Throws if any column name is not in the whitelist — prevents SQL injection via
 * crafted backup files that contain malicious column names.
 */
export function validateColumns(tableName: string, columns: string[]): void {
  const cache = buildValidColumnsCache();
  const valid = cache.get(tableName);
  if (!valid) {
    throw new Error(`Unknown table "${tableName}" — not in schema`);
  }
  for (const col of columns) {
    if (!valid.has(col)) {
      throw new Error(
        `Invalid column "${col}" for table "${tableName}" — not in schema`,
      );
    }
  }
}
