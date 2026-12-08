/**
 * The limit-value tag (0025) as the restore step sees it: a wider column with
 * no converter, so a backup from before the tag restores its limits as saved,
 * $1,000,000 included (an older SQLite install could hold it).
 */
import { describe, it, expect } from "vitest";
import { tagConverters } from "@/lib/db/migrate/migration-converters";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";

const TAG = "0025_v0112_limit_value";
const TAGS = pgJournal.entries.map((e) => e.tag);

/** Invented limits: a rate, a dollar limit and one over $999,999.999999. */
const LIMITS = [
  { id: 1, tax_year: 2026, limit_type: "invented_rate", value: "0.370000" },
  { id: 2, tax_year: 2026, limit_type: "invented_limit", value: "23500.00" },
  {
    id: 3,
    tax_year: 2026,
    limit_type: "invented_million",
    value: "1000000.000000",
  },
];

describe("the limit-value tag", () => {
  it("is the journal's tag after the spouse-link tag in both dialects, with no converter", () => {
    expect(TAGS.indexOf(TAG)).toBe(TAGS.indexOf("0024_v0111_spouse_link") + 1);
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
    expect(tagConverters(TAG)).toEqual([]);
  });

  it("a backup from before the tag restores its limits as saved", () => {
    const { tables } = transformBackupToCurrentSchema(
      { contribution_limits: structuredClone(LIMITS) },
      TAGS[TAGS.indexOf(TAG) - 1]!,
      TAGS.at(-1)!,
    );
    expect(tables["contribution_limits"]).toEqual(LIMITS);
  });
});
