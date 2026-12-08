/**
 * CLI tool: Import a JSON backup file into the database.
 *
 * Supports cross-version imports (v0.1.x backups are auto-transformed).
 *
 * Usage:
 *   pnpm backup:import ./backup.json              # Import backup
 *   pnpm backup:import --dry-run ./backup.json     # Preview without writing
 */

import * as fs from "fs";
import * as path from "path";
import { withAsyncTransactions } from "../src/lib/db/sqlite-transactions";
import { loadEnvFile } from "../src/lib/db/env-file";

function getDialect(): "postgresql" | "sqlite" {
  const url = process.env.DATABASE_URL;
  if (
    url &&
    (url.startsWith("postgres://") || url.startsWith("postgresql://"))
  ) {
    return "postgresql";
  }
  return "sqlite";
}

function readSchemaVersion(): string {
  try {
    const dialect = getDialect();
    const journalDir = dialect === "postgresql" ? "drizzle" : "drizzle-sqlite";
    const journalPath = path.join(
      process.cwd(),
      journalDir,
      "meta",
      "_journal.json",
    );
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf-8"));
    const entries = journal.entries;
    return entries?.[entries.length - 1]?.tag ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** The SQLite file the import opens, and names as its target. */
function sqlitePath(): string {
  return process.env.SQLITE_PATH ?? "data/ledgr.db";
}

/** Where the import writes, without the password: `.env` may have chosen it. */
function describeTarget(): string {
  if (getDialect() === "sqlite") return `SQLite ${path.resolve(sqlitePath())}`;
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return `PostgreSQL ${url.host}${url.pathname}`;
  } catch {
    return "PostgreSQL (DATABASE_URL doesn't parse as a URL)";
  }
}

/** The import's counts, and what it changed in the backup's rows: values
 *  set to their column's default and links to rows the backup lacks
 *  cleared (the Versions page lists the same). */
function reportImport(result: {
  restoredTables: number;
  restoredRows: number;
  valueNotes: {
    table: string;
    column: string;
    value: unknown;
    defaultedTo: string;
    rows: number;
  }[];
  linkNotes: { table: string; column: string; rows: number }[];
}) {
  console.error(
    `Import complete: ${result.restoredTables} tables, ${result.restoredRows} rows`,
  );
  for (const n of result.valueNotes)
    console.error(
      `  Set to default: ${n.table}.${n.column} ${JSON.stringify(n.value)} became ${n.defaultedTo} (${n.rows} rows)`,
    );
  for (const n of result.linkNotes)
    console.error(
      `  Link cleared (row it points at not in the backup): ${n.table}.${n.column} (${n.rows} rows)`,
    );
}

async function run() {
  loadEnvFile();
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const filePath = args.find((a) => !a.startsWith("--"));

  if (!filePath) {
    console.error("Usage: pnpm backup:import [--dry-run] <backup.json>");
    process.exit(1);
  }

  if (!fs.existsSync(filePath)) {
    console.error(`File not found: ${filePath}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(filePath, "utf-8");
  const backup = JSON.parse(raw);

  if (!backup.schemaVersion || !backup.tables) {
    console.error("Invalid backup file: missing schemaVersion or tables");
    process.exit(1);
  }

  const currentVersion = readSchemaVersion();
  console.error(`Target: ${describeTarget()}`);
  console.error(`Backup schema: ${backup.schemaVersion}`);
  console.error(`Current schema: ${currentVersion}`);

  // Import the transformer (uses tsconfig paths, so this script must run via tsx)
  const { transformBackupToCurrentSchema } =
    await import("../src/lib/db/backup/backup-transforms");

  const { tables, transformed, sourceVersion } = transformBackupToCurrentSchema(
    backup.tables,
    backup.schemaVersion,
    currentVersion,
    backup.exportedAt,
  );

  if (transformed) {
    console.error(`Transformed from ${sourceVersion} to ${currentVersion}`);
  } else {
    console.error("Schema versions match — no transformation needed");
  }

  // Summary
  const tableNames = Object.keys(tables).filter(
    (t) => Array.isArray(tables[t]) && tables[t].length > 0,
  );
  const totalRows = tableNames.reduce(
    (sum, t) => sum + (tables[t]?.length ?? 0),
    0,
  );

  console.error(`\nTables with data: ${tableNames.length}`);
  console.error(`Total rows: ${totalRows}`);

  if (dryRun) {
    console.error("\n--- Dry run summary ---");
    for (const t of tableNames) {
      console.error(`  ${t}: ${tables[t]?.length ?? 0} rows`);
    }
    console.error("\nNo changes made (--dry-run).");
    return;
  }

  // Actual import — delegate to version-logic
  console.error("\nImporting...");

  // We need a DB connection + the importBackup function
  const dialect = getDialect();

  if (dialect === "postgresql") {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const schema = await import("../src/lib/db/schema");

    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl:
        process.env.DATABASE_SSL === "true"
          ? { rejectUnauthorized: false }
          : false,
    });

    try {
      const db = drizzle(pool, { schema });
      const { importBackup } =
        await import("../src/lib/db/backup/version-logic");
      const result = await importBackup(
        db,
        {
          schemaVersion: backup.schemaVersion,
          exportedAt: backup.exportedAt,
          tables: backup.tables, // importBackup handles transformation internally
          sourceDialect: backup.sourceDialect,
          // A non-admin's export: today's logins and credentials stay.
          householdOnly: backup.householdOnly === true ? true : undefined,
        },
        // Run by the server's operator: the whole backup, as an admin's.
        { asAdmin: true, user: "import-backup script" },
      );
      reportImport(result);
    } finally {
      await pool.end();
    }
  } else {
    const Database = (await import("better-sqlite3")).default;
    const { drizzle } = await import("drizzle-orm/better-sqlite3");
    const schemaSqlite = await import("../src/lib/db/schema-sqlite");

    const dbPath = sqlitePath();
    if (!fs.existsSync(dbPath)) {
      console.error(`SQLite database not found: ${dbPath}`);
      process.exit(1);
    }

    const sqlite = new Database(dbPath);
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("foreign_keys = ON");

    try {
      const db = withAsyncTransactions(
        drizzle(sqlite, { schema: schemaSqlite }),
        sqlite,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ) as any;
      const { importBackup } =
        await import("../src/lib/db/backup/version-logic");
      const result = await importBackup(
        db,
        {
          schemaVersion: backup.schemaVersion,
          exportedAt: backup.exportedAt,
          tables: backup.tables,
          sourceDialect: backup.sourceDialect,
          // A non-admin's export: today's logins and credentials stay.
          householdOnly: backup.householdOnly === true ? true : undefined,
        },
        // Run by the server's operator: the whole backup, as an admin's.
        { asAdmin: true, user: "import-backup script" },
      );
      reportImport(result);
    } finally {
      sqlite.close();
    }
  }
}

run().catch((err) => {
  // A failed query's driver error (ECONNREFUSED, …) is its cause.
  const cause = err.cause instanceof Error ? ` (${err.cause.message})` : "";
  console.error("Import failed:", `${err.message}${cause}`);
  process.exit(1);
});
