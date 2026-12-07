/**
 * Version create, restore, export and import, each in one transaction; a restore or import reads
 * today's rows under its truncate's lock. Versions share the live database: keep external backups.
 */

import { readFileSync } from "fs";
import { join } from "path";
import { sql, eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "../schema";
import { isPostgres } from "../dialect";
import { encodeJsonbForPgImport } from "./jsonb-import";
import { ONE_SNAPSHOT, readVersionTables } from "./version-snapshot";
import { assertReferencesHold } from "./restore-references-pg";
import {
  jsonColumnsFor,
  jsonbColumnsOnClient,
  missingJsonb,
  restoredValue,
} from "./restored-values";
import {
  lockTablesForTruncate,
  truncateTables,
  resetSequences,
  tablesWithIdColumn,
  validateColumns,
  execRaw,
} from "../compat";
import { reconcileReferenceData } from "../migrate/reference-data";
import {
  VERSION_TABLE_NAMES,
  VERSION_TABLES,
  tablesTakenCount,
} from "./version-tables";
import { householdOnlyTables, withInstallationRows } from "./installation-rows";
import { checkImportedValues, checkRestoredValues } from "./closed-set-columns";
import { log } from "@/lib/logger";
import { transformFromSource } from "./restore-source";
import { versionRetention } from "./version-retention";
import { writeStamp } from "@/lib/utils/clock";

/** An INSERT's columns: the union of every row's keys, since a backup transform can append a
 *  row with other keys (rows[0] alone would drop columns or NULL a NOT NULL one). */
function unionColumns(rows: Record<string, unknown>[]): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    for (const k of Object.keys(row)) seen.add(k);
  }
  return [...seen];
}

/**
 * Derive CURRENT_SCHEMA_VERSION from the drizzle journal automatically.
 * This reads drizzle/meta/_journal.json and picks the tag of the last entry,
 * so the version stays in sync with migrations without manual updates.
 */
function readSchemaVersion(): string {
  try {
    const journalPath = join(process.cwd(), "drizzle", "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf-8")) as {
      entries: { tag: string }[];
    };
    const entries = journal.entries; // parsed from disk, cast: kept guarded
    if (!entries || entries.length === 0) {
      throw new Error("No entries in drizzle journal");
    }
    return entries[entries.length - 1]!.tag;
  } catch (err) {
    // During build or if journal is missing, fall back to a safe default
    log("warn", "schema_version_read_failed", {
      error: err instanceof Error ? err.message : String(err),
    });
    return "unknown";
  }
}

/** Latest migration tag — derived from drizzle/meta/_journal.json at startup. */
const CURRENT_SCHEMA_VERSION = readSchemaVersion();

type CreateVersionInput = {
  name: string;
  description?: string;
  type: "auto" | "manual";
  createdBy: string;
};

type VersionResult = {
  id: number;
  name: string;
  versionType: string;
  tableCount: number;
  totalRows: number;
  sizeEstimateBytes: number | null;
  createdAt: Date;
};

export async function createVersion(
  database: NodePgDatabase<typeof schema>,
  input: CreateVersionInput,
): Promise<VersionResult> {
  // Read all tables from one snapshot + write the version in one transaction
  const result = await database.transaction(async (tx) => {
    const tableData = Object.entries(await readVersionTables(tx)).map(
      ([tableName, rows]) => ({ tableName, rows, rowCount: rows.length }),
    );

    const totalRows = tableData.reduce((sum, t) => sum + t.rowCount, 0);
    const jsonStr = JSON.stringify(tableData.map((t) => t.rows));
    const sizeEstimate = Buffer.byteLength(jsonStr, "utf8");

    const rows = await tx
      .insert(schema.stateVersions)
      .values({
        name: input.name,
        description: input.description ?? null,
        versionType: input.type,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        tableCount: tableData.length,
        totalRows,
        sizeEstimateBytes: sizeEstimate,
        createdBy: input.createdBy,
      })
      .returning();

    const version = rows[0]!;

    for (const td of tableData) {
      await tx.insert(schema.stateVersionTables).values({
        versionId: version.id,
        tableName: td.tableName,
        rowCount: td.rowCount,
        data: td.rows as unknown[],
      });
    }

    return version;
  }, ONE_SNAPSHOT);

  // Post-commit: clean up old auto versions beyond retention
  await cleanupAutoVersions(database);

  return {
    id: result.id,
    name: result.name,
    versionType: result.versionType,
    tableCount: result.tableCount,
    totalRows: result.totalRows,
    sizeEstimateBytes: result.sizeEstimateBytes,
    createdAt: result.createdAt,
  };
}

async function cleanupAutoVersions(database: NodePgDatabase<typeof schema>) {
  try {
    const settings = await database.select().from(schema.appSettings);
    const retentionSetting = settings.find(
      (s) => s.key === "version_retention_count",
    );
    const retention = versionRetention(retentionSetting?.value);

    const autoVersions = await database
      .select({ id: schema.stateVersions.id })
      .from(schema.stateVersions)
      .where(eq(schema.stateVersions.versionType, "auto"))
      .orderBy(sql`${schema.stateVersions.createdAt} DESC`);

    if (autoVersions.length > retention) {
      const toDelete = autoVersions.slice(retention);
      for (const v of toDelete) {
        await database
          .delete(schema.stateVersions)
          .where(eq(schema.stateVersions.id, v.id));
      }
    }
  } catch (err) {
    log("warn", "cleanup_auto_versions_failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/** Inserts one table's rows, 500 to a statement; returns how many. */
async function insertRows(
  tx: Parameters<typeof execRaw>[0],
  tableName: string,
  rows: Record<string, unknown>[],
  sourceDialect?: "postgres" | "sqlite",
): Promise<number> {
  const columns = unionColumns(rows);
  validateColumns(tableName, columns);
  const jsonb = await jsonColumnsFor(tx, tableName, sourceDialect);
  const colList = columns.map((c) => `"${c}"`).join(", ");
  const BATCH_SIZE = 500;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const valueClauses = batch.map((row) => {
      const values = columns.map((col) =>
        restoredValue(row[col], jsonb.get(col)),
      );
      return sql`(${sql.join(values, sql.raw(", "))})`;
    });
    await execRaw(
      tx,
      sql`INSERT INTO ${sql.raw(`"${tableName}"`)} (${sql.raw(colList)}) VALUES ${sql.join(valueClauses, sql.raw(", "))}`,
    );
  }
  return rows.length;
}

export async function restoreVersion(
  database: NodePgDatabase<typeof schema>,
  versionId: number,
  by: { asAdmin: boolean; user: string },
) {
  const [version] = await database
    .select()
    .from(schema.stateVersions)
    .where(eq(schema.stateVersions.id, versionId));

  if (!version) {
    throw new Error(`Version ${versionId} not found`);
  }

  const tableDatas = await database
    .select()
    .from(schema.stateVersionTables)
    .where(eq(schema.stateVersionTables.versionId, versionId));

  // Transform version-row data if it was created at an older schema version.
  // Every table the version lists goes in, an empty one as empty, as an import's.
  const rawTableMap: Record<string, unknown[]> = {};
  for (const t of tableDatas)
    rawTableMap[t.tableName] = Array.isArray(t.data) ? t.data : [];

  const { tables: transformedMap } = transformFromSource(
    rawTableMap,
    { from: version.schemaVersion, to: CURRENT_SCHEMA_VERSION },
    isPostgres() ? "postgres" : "sqlite",
    version.createdAt,
  );

  // Rebuild the table data map with transformed data, including tables the
  // transform rebuilt that the version doesn't carry (e.g. a newer schema's).
  const tableDataMap = new Map<string, { data: unknown }>(
    tableDatas.map((t) => [t.tableName, { data: t.data }]),
  );

  // Wrap in a transaction so truncate + inserts are atomic.
  // If anything fails, the database rolls back to its pre-restore state.
  let restoredRows = 0;

  const notes = await database.transaction(async (tx) => {
    await lockTablesForTruncate(tx, VERSION_TABLE_NAMES);
    const { tables: fencedTables, ...checked } = checkRestoredValues(
      await withInstallationRows(tx, transformedMap, by),
    );
    for (const [tableName, data] of Object.entries(fencedTables))
      tableDataMap.set(tableName, { data });
    await truncateTables(tx, VERSION_TABLE_NAMES);

    const sortedTables = [...VERSION_TABLES].sort((a, b) => a.tier - b.tier);

    for (const tableEntry of sortedTables) {
      const tableData = tableDataMap.get(tableEntry.name);
      if (
        !tableData ||
        !Array.isArray(tableData.data) ||
        tableData.data.length === 0
      ) {
        continue;
      }

      const rows = tableData.data as Record<string, unknown>[];
      restoredRows += await insertRows(tx, tableEntry.name, rows);
    }

    await resetSequences(tx, VERSION_TABLE_NAMES);

    try {
      await tx.insert(schema.changeLog).values({
        tableName: "state_versions",
        recordId: versionId,
        fieldName: "restore",
        oldValue: null,
        // eslint-disable-next-line no-restricted-syntax -- Drizzle ORM jsonb column requires unknown type
        newValue: { action: "restore", versionName: version.name } as unknown,
        changedBy: by.user,
      });
    } catch {
      // Non-critical
    }
    return checked;
  });

  // The version's reference rows replaced today's: re-add any the seed has
  // that it lacks (a newer tax year), as the next start would.
  await reconcileReferenceData(database);

  const versioned = Object.fromEntries(tableDatas.map((t) => [t.tableName, 1]));
  const restoredTables = tablesTakenCount(versioned, by);
  return { restoredTables, restoredRows, ...notes };
}

export type BackupData = {
  schemaVersion: string;
  exportedAt: string;
  tables: Record<string, unknown[]>;
  // The dialect the export ran against; absent is treated as "postgres" on import.
  sourceDialect?: "postgres" | "sqlite";
  householdOnly?: true; // exported by someone who isn't an admin (householdOnlyTables)
};
type RawDb = Parameters<typeof withInstallationRows>[0];

export async function exportBackup(
  database: NodePgDatabase<typeof schema>,
  by: { asAdmin: boolean },
): Promise<BackupData> {
  const tables = await database.transaction(readVersionTables, {
    ...ONE_SNAPSHOT,
    accessMode: "read only",
  });

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: writeStamp().toISOString(),
    tables: by.asAdmin ? tables : householdOnlyTables(tables),
    sourceDialect: isPostgres() ? "postgres" : "sqlite",
    ...(by.asAdmin ? {} : { householdOnly: true as const }),
  };
}

export async function importBackup(
  database: NodePgDatabase<typeof schema>,
  backup: BackupData,
  by: { asAdmin: boolean; user: string },
) {
  // Transform the backup to the current schema if needed.
  const { tables: transformedTables, transformed } = transformFromSource(
    backup.tables,
    { from: backup.schemaVersion, to: CURRENT_SCHEMA_VERSION },
    backup.sourceDialect,
    backup.exportedAt,
  );

  if (transformed) {
    log("info", "backup_import_transformed", {
      from: backup.schemaVersion,
      to: CURRENT_SCHEMA_VERSION,
    });
  }

  /** The backup as written, against today's rows read through the writing `tx` only. */
  const prepare = async (tx: RawDb) => {
    const { tables, ...checked } = checkImportedValues(
      await withInstallationRows(tx, transformedTables, {
        asAdmin: by.asAdmin,
        householdOnly: backup.householdOnly === true,
        sourceDialect: backup.sourceDialect,
      }),
    );
    // Validate structure — tables present in backup must be arrays
    for (const tableName of VERSION_TABLE_NAMES) {
      if (tables[tableName] !== undefined && !Array.isArray(tables[tableName]))
        throw new Error(`Backup table ${tableName} data must be an array`);
    }
    const schemaVersion = CURRENT_SCHEMA_VERSION;
    return { backup: { ...backup, schemaVersion, tables }, notes: checked };
  };

  const { notes, ...result } = isPostgres()
    ? await importBackupPg(database, prepare, by.user)
    : await importBackupSqlite(database, prepare, by.user);
  // The backup's reference rows replaced today's (see restoreVersion).
  await reconcileReferenceData(database);
  const taken = { asAdmin: by.asAdmin && backup.householdOnly !== true };
  const restoredTables = tablesTakenCount(transformedTables, taken);
  return { ...result, restoredTables, ...notes };
}

async function importBackupPg<N>(
  database: NodePgDatabase<typeof schema>,
  prepare: (tx: RawDb) => Promise<{ backup: BackupData; notes: N }>,
  user: string,
): Promise<{ restoredRows: number; notes: N }> {
  // Use a dedicated connection so TRUNCATE, SET session_replication_role,
  // and all INSERTs run on the same connection in a single transaction.
  const { pool } = await import("../index");
  if (!pool)
    throw new Error(
      "PG pool not available — importBackupPg requires PostgreSQL",
    );
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET session_replication_role = 'replica'");

    const tx = drizzle(client, { schema });
    await lockTablesForTruncate(tx, VERSION_TABLE_NAMES);
    const { backup, notes } = await prepare(tx);
    await truncateTables(tx, VERSION_TABLE_NAMES);

    let restoredRows = 0;
    const sortedTables = [...VERSION_TABLES].sort((a, b) => a.tier - b.tier);

    const jsonbCols = await jsonbColumnsOnClient(
      client,
      sortedTables.map((t) => t.name),
    );

    for (const tableEntry of sortedTables) {
      const rows = backup.tables[tableEntry.name] as Record<string, unknown>[]; // an older backup lacks newer tables
      if (!rows || rows.length === 0) continue;

      const tableJsonbCols = jsonbCols.get(tableEntry.name) ?? new Map();
      const columns = unionColumns(rows);
      validateColumns(tableEntry.name, columns);
      const colList = columns.map((c) => `"${c}"`).join(", ");
      const BATCH_SIZE = 500;

      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const batch = rows.slice(i, i + BATCH_SIZE);
        const params: unknown[] = [];
        const valueClauses = batch.map((row) => {
          const placeholders = columns.map((col) => {
            const val = row[col];
            if (val === null || val === undefined)
              return missingJsonb(tableJsonbCols.get(col));
            if (tableJsonbCols.has(col)) {
              params.push(encodeJsonbForPgImport(val, backup.sourceDialect));
              return `$${params.length}::jsonb`;
            }
            params.push(val);
            return `$${params.length}`;
          });
          return `(${placeholders.join(", ")})`;
        });
        await client.query(
          `INSERT INTO "${tableEntry.name}" (${colList}) VALUES ${valueClauses.join(", ")}`,
          params,
        );
        restoredRows += batch.length;
      }
    }

    for (const tableName of tablesWithIdColumn(VERSION_TABLE_NAMES)) {
      await client.query(
        `SELECT setval(pg_get_serial_sequence('"${tableName}"', 'id'), COALESCE((SELECT MAX(id) FROM "${tableName}"), 0) + 1, false)`,
      );
    }

    await assertReferencesHold(client);
    await client.query("COMMIT");

    // Log import (non-critical)
    try {
      await database.insert(schema.changeLog).values({
        tableName: "state_versions",
        recordId: 0,
        fieldName: "import",
        oldValue: null,
        newValue: {
          action: "import",
          exportedAt: backup.exportedAt,
          // eslint-disable-next-line no-restricted-syntax -- Drizzle ORM jsonb column requires unknown type
        } as unknown,
        changedBy: user,
      });
    } catch {
      // Non-critical
    }

    return { restoredRows, notes };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    await client
      .query("SET session_replication_role = 'origin'")
      .catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function importBackupSqlite<N>(
  database: NodePgDatabase<typeof schema>,
  prepare: (tx: RawDb) => Promise<{ backup: BackupData; notes: N }>,
  user: string,
): Promise<{ restoredRows: number; notes: N }> {
  let restoredRows = 0;
  const sortedTables = [...VERSION_TABLES].sort((a, b) => a.tier - b.tier);

  const notes = await database.transaction(async (tx) => {
    const { backup, notes: checked } = await prepare(tx);
    const source = backup.sourceDialect;
    await truncateTables(tx, VERSION_TABLE_NAMES);

    for (const tableEntry of sortedTables) {
      const rows = backup.tables[tableEntry.name] as Record<string, unknown>[]; // an older backup lacks newer tables
      if (!rows || rows.length === 0) continue;

      restoredRows += await insertRows(tx, tableEntry.name, rows, source);
    }

    try {
      await tx.insert(schema.changeLog).values({
        tableName: "state_versions",
        recordId: 0,
        fieldName: "import",
        oldValue: null,
        newValue: {
          action: "import",
          exportedAt: backup.exportedAt,
          // eslint-disable-next-line no-restricted-syntax -- Drizzle ORM jsonb column requires unknown type
        } as unknown,
        changedBy: user,
      });
    } catch {
      // Non-critical
    }
    return checked;
  });

  return { restoredRows, notes };
}
