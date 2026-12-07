/**
 * The Part D tag (0032) as the restore step sees it: a column with a
 * default and no converter, so a backup from before the tag (no column)
 * passes through without it, and the restore's insert leaves it to the
 * column's default (on Part D); a backup with the column keeps it as saved.
 */
import { describe, it, expect } from "vitest";
import { tagConverters } from "@/lib/db/migrate/migration-converters";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";

const TAG = "0032_v0112_part_d";
const TAGS = pgJournal.entries.map((e) => e.tag);

/** Two invented adults. */
const PEOPLE = [
  { id: 71, name: "Invented Ann", date_of_birth: "1955-05-01" },
  { id: 72, name: "Invented Ben", date_of_birth: "1957-08-15" },
];

describe("the Part D tag", () => {
  it("is the journal's tag after the budget-changes tag in both dialects, with no converter", () => {
    expect(TAGS.indexOf(TAG)).toBe(
      TAGS.indexOf("0031_v0112_budget_changes") + 1,
    );
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
    expect(tagConverters(TAG)).toEqual([]);
  });

  it("a backup from before the tag passes through with no Part D column, for the default to fill", () => {
    const { tables } = transformBackupToCurrentSchema(
      { people: PEOPLE.map((p) => ({ ...p })) },
      TAGS[TAGS.indexOf(TAG) - 1]!,
      TAGS.at(-1)!,
    );
    expect(tables["people"]).toEqual(PEOPLE);
  });

  it("a backup with the column keeps each person's enrollment as saved", () => {
    const saved = PEOPLE.map((p) => ({
      ...p,
      medicare_part_d: p.id === 71,
    }));
    const { tables } = transformBackupToCurrentSchema(
      { people: structuredClone(saved) },
      TAGS[TAGS.indexOf(TAG) - 1]!,
      TAGS.at(-1)!,
    );
    expect(tables["people"]).toEqual(saved);
  });
});
