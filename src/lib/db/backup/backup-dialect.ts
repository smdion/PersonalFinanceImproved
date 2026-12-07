/** A backup's dialect: the form its rows hold JSON in. */
import { isPostgres } from "../dialect";

export type BackupDialect = "postgres" | "sqlite";

/** A backup with its dialect resolved (restore-source.ts withSourceDialect). */
export type Sourced<B> = B & { sourceDialect: BackupDialect };

/** This install's dialect as a backup names it; also the dialect of a backup that names none,
 *  whose rows are read and written in this install's form. */
export function installBackupDialect(): BackupDialect {
  return isPostgres() ? "postgres" : "sqlite";
}
