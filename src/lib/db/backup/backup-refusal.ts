/** A restore or import refused for a value in the backup, before anything is
 *  written. Its message names the values and says what to do. */
export class BackupRefusal extends Error {}

/** Where the rows come from: a stored version, or an uploaded backup file. */
export type BackupSource = "restore" | "import";
