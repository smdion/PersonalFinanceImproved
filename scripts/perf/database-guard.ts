/**
 * The page timer runs procedures that write (projection_cache, market_closes), so it runs only on
 * a throwaway copy or a test database: a PostgreSQL database, or a SQLite file, whose name starts
 * with one of DATABASE_PREFIXES. Read from the same variables the app's db module reads.
 */
import * as path from "node:path";

export const DATABASE_PREFIXES = ["ledgr_realdata_", "ledgr_test"] as const;

/** An environment; DATABASE_URL and SQLITE_PATH pick the app's database (lib/db/dialect.ts). */
type DatabaseEnv = Record<string, string | undefined>;

/** The database the app would open with this environment, by name. */
export function databaseName(env: DatabaseEnv): {
  dialect: "postgresql" | "sqlite";
  name: string;
} {
  const url = env.DATABASE_URL;
  if (url && /^postgres(ql)?:\/\//.test(url))
    return {
      dialect: "postgresql",
      name: decodeURIComponent(new URL(url).pathname.replace(/^\//, "")),
    };
  const file = path.basename(env.SQLITE_PATH ?? "data/ledgr.db");
  return { dialect: "sqlite", name: file.replace(/\.(db|sqlite3?)$/, "") };
}

/** Throws unless the database is one the timer may run on. */
export function assertTimerDatabase(env: DatabaseEnv): string {
  const { dialect, name } = databaseName(env);
  if (!DATABASE_PREFIXES.some((prefix) => name.startsWith(prefix)))
    throw new Error(
      `page-calls: refusing ${dialect} database "${name}": only names starting with ${DATABASE_PREFIXES.join(" or ")} (some reads write)`,
    );
  return name;
}
