/**
 * The JSON-quote tag (v0113-sqlite-json-quote.ts) on the restore path and on a SQLite database:
 * a JSON column's text that isn't JSON becomes its string as JSON text, anything else stays, and
 * a replay writes nothing. A PostgreSQL backup, and one naming no dialect restored on
 * PostgreSQL, keep their strings as they are.
 */
import { describe, it, expect, afterEach } from "vitest";
import Database from "better-sqlite3";
import {
  JSON_COLUMNS_AT_TAG,
  SQLITE_JSON_QUOTE_CONVERTER,
} from "@/lib/db/migrate/v0113-sqlite-json-quote";
import { schemaColumnsOfType } from "@/lib/db/backup/schema-columns";
import { transformFromSource } from "@/lib/db/backup/restore-source";
import { installBackupDialect } from "@/lib/db/backup/backup-dialect";
import { runConverterSqlite } from "@/lib/db/migrate/migration-converters";
import {
  expectRestoreReplaySafe,
  expectSqliteReplaySafe,
} from "./converter-replay";
import { AFTER, SETTINGS, TAG, storedBefore } from "./sqlite-json-quote-cases";

const BEFORE_TAG = "0032_v0112_part_d";

/** Each table's JSON columns, by id, as `AFTER` lists them. */
function jsonColumnsOf(tables: Record<string, readonly unknown[] | undefined>) {
  return Object.fromEntries(
    Object.entries(AFTER).map(([table, rows]) => [
      table,
      rows.map((want) => {
        const row = (tables[table] ?? []).find(
          (r) => (r as { id: number }).id === want.id,
        ) as Record<string, unknown>;
        return Object.fromEntries(Object.keys(want).map((k) => [k, row[k]]));
      }),
    ]),
  );
}

describe("the JSON-quote tag", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env = { ...env };
  });

  it("names every JSON column of the schema at the tag", () => {
    const live = Object.fromEntries(
      [...schemaColumnsOfType((type) => type === "jsonb")].map(
        ([table, columns]) => [table, columns.map((c) => c.name).sort()],
      ),
    );
    const frozen = Object.fromEntries(
      Object.entries(JSON_COLUMNS_AT_TAG).map(([table, columns]) => [
        table,
        [...columns].sort(),
      ]),
    );
    expect(frozen).toEqual(live);
  });

  it("quotes text that isn't JSON in each column kind on restore, and a replay writes nothing", () => {
    const tables = expectRestoreReplaySafe(
      SQLITE_JSON_QUOTE_CONVERTER,
      storedBefore(),
    );
    expect(jsonColumnsOf(tables)).toEqual(AFTER);
  });

  it("a SQLite backup from before the tag is quoted by the restore ladder", () => {
    const { tables } = transformFromSource(
      storedBefore(),
      { from: BEFORE_TAG, to: TAG },
      "sqlite",
      undefined,
    );
    expect(jsonColumnsOf(tables)).toEqual(AFTER);
  });

  it("a PostgreSQL backup's string scalars stay its strings", () => {
    const setting = { id: 1, key: "invented_text", value: "plain words" };
    const { tables } = transformFromSource(
      { app_settings: [setting] },
      { from: BEFORE_TAG, to: TAG },
      "postgres",
      undefined,
    );
    expect(tables["app_settings"]).toEqual([setting]);
  });

  it("a backup naming no dialect reads as this install's (so on PostgreSQL as the case above)", () => {
    process.env.DATABASE_URL = "postgresql://invented@localhost/none";
    expect(installBackupDialect()).toBe("postgres");
    delete process.env.DATABASE_URL;
    expect(installBackupDialect()).toBe("sqlite");
  });

  it("quotes on a SQLite database, and a replay writes nothing", () => {
    const db = new Database(":memory:");
    db.exec(
      "CREATE TABLE app_settings (id integer PRIMARY KEY, key text NOT NULL, value text NOT NULL)",
    );
    const insert = db.prepare(
      "INSERT INTO app_settings (id, key, value) VALUES (?, ?, ?)",
    );
    for (const s of SETTINGS) insert.run(s.id, s.key, s.before);
    expectSqliteReplaySafe(db, SQLITE_JSON_QUOTE_CONVERTER);
    expect(db.prepare("SELECT id, value FROM app_settings").all()).toEqual(
      SETTINGS.map((s) => ({ id: s.id, value: s.after })),
    );
    expect(
      runConverterSqlite(
        db,
        { [TAG]: SQLITE_JSON_QUOTE_CONVERTER },
        TAG,
        "afterSql",
      )?.updates,
    ).toBe(0);
    db.close();
  });
});
