/** The schema version a backup is labelled with: the latest migration's tag. */
import { readFileSync } from "fs";
import { join } from "path";

/**
 * The last tag in drizzle/meta/_journal.json (drizzle-sqlite's journal holds the same tags).
 * Throws when the journal can't be read or holds no entry; each caller names its fallback.
 */
export function readSchemaVersion(): string {
  const journalPath = join(process.cwd(), "drizzle", "meta", "_journal.json");
  const journal: unknown = JSON.parse(readFileSync(journalPath, "utf-8"));
  const entries =
    typeof journal === "object" && journal !== null && "entries" in journal
      ? journal.entries
      : undefined;
  const last: unknown = Array.isArray(entries) ? entries.at(-1) : undefined;
  if (
    typeof last === "object" &&
    last !== null &&
    "tag" in last &&
    typeof last.tag === "string"
  )
    return last.tag;
  throw new Error("No entries in drizzle journal");
}
