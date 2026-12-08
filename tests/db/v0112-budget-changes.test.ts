/**
 * The budget changes tag (v0112-budget-changes.ts) as the restore step runs
 * it: each year's per-person budget change is copied onto every Retirement
 * Profile, amounts unchanged; the per-person rows stay; a replay writes
 * nothing.
 */
import { describe, it, expect } from "vitest";
import {
  BUDGET_CHANGES_CONVERTER,
  BUDGET_CHANGES_COPIED_KEY,
  BUDGET_CHANGES_TAG,
} from "@/lib/db/migrate/v0112-budget-changes";
import { tagConverters } from "@/lib/db/migrate/migration-converters";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";
import { expectRestoreReplaySafe } from "./converter-replay";
import {
  AFTER,
  NOTES,
  OLD_ROWS,
  PEOPLE,
  PROFILES,
  TAG,
} from "./budget-changes-cases";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
const TAGS = pgJournal.entries.map((e) => e.tag);
const NEW = "retirement_budget_changes";
const MARKER = {
  table: "app_settings",
  row: { key: BUDGET_CHANGES_COPIED_KEY, value: { tag: TAG } },
};

/** A backup's rows as stored before the tag. */
const backup = (
  profiles: Row[] = PROFILES,
  old: Row[] = OLD_ROWS,
  people: Row[] = PEOPLE,
): Tables => ({
  people,
  retirement_profiles: profiles,
  retirement_budget_overrides: old,
  retirement_budget_changes: [],
});

/** Each copied change, in (profile, year) order, as numbers. */
const changes = (t: Record<string, unknown[]>) =>
  ((t["retirement_budget_changes"] ?? []) as Row[])
    .map((c) => ({
      profileId: Number(c["profile_id"]),
      year: Number(c["projection_year"]),
      monthly: Number(c["override_monthly_budget"]),
      notes: c["notes"] ?? null,
    }))
    .sort((a, b) => a.profileId - b.profileId || a.year - b.year);
const oldIds = (t: Record<string, unknown[]>) =>
  (t["retirement_budget_overrides"] as Row[]).map((r) => r["id"]);

describe("the budget changes tag", () => {
  it("is the journal's tag after the Retirement budget tag in both dialects, its converter after the SQL", () => {
    expect(BUDGET_CHANGES_TAG).toBe(TAG);
    expect(TAGS.indexOf(TAG)).toBe(
      TAGS.indexOf("0030_v0112_retirement_budget") + 1,
    );
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
    expect(tagConverters(TAG)).toEqual([BUDGET_CHANGES_CONVERTER]);
    expect(BUDGET_CHANGES_CONVERTER.runs).toBe("afterSql");
  });

  it("copies each year onto every profile, keeps the old rows, and a replay writes nothing", () => {
    const tables = expectRestoreReplaySafe(BUDGET_CHANGES_CONVERTER, backup());
    expect(changes(tables)).toEqual(AFTER);
    expect(oldIds(tables)).toEqual(OLD_ROWS.map((r) => r.id));
  });

  it("counts the copies, the collisions and the rows left in the old table, and writes the marker", () => {
    const r = BUDGET_CHANGES_CONVERTER.convert(backup());
    expect(r.inserts?.filter((i) => i.table === NEW)).toHaveLength(
      AFTER.length,
    );
    expect(r.inserts?.filter((i) => i.table === "app_settings")).toEqual([
      MARKER,
    ]);
    expect(r).not.toHaveProperty("deletes");
    expect(r.notes).toEqual(NOTES);
  });

  it("copies nothing again once the marker exists: deleted changes stay deleted, a later profile gets none", () => {
    const tables = expectRestoreReplaySafe(BUDGET_CHANGES_CONVERTER, backup());
    const emptied = {
      ...tables,
      retirement_profiles: [...PROFILES, { id: 3, name: "Later Plan" }],
      retirement_budget_changes: [],
    } as Tables;
    expect(BUDGET_CHANGES_CONVERTER.convert(emptied)).toEqual({
      updates: [],
      notes: [],
    });
  });

  it("leaves out a row without a readable year or amount, and counts it", () => {
    const r = BUDGET_CHANGES_CONVERTER.convert(
      backup(
        [PROFILES[0]!],
        [
          ...OLD_ROWS,
          {
            id: 25,
            person_id: 1,
            projection_year: null,
            override_monthly_budget: "1.00",
          },
          { id: 26, person_id: 1, projection_year: 2055 },
        ],
      ),
    );
    expect(r.inserts?.filter((i) => i.table === NEW)).toHaveLength(3);
    expect(r.notes[2]).toBe(
      "budget changes left in retirement_budget_overrides, unread: 6 (not copied: 3, of them without a readable year or amount: 2)",
    );
  });

  it("in a collision without the primary person's row, copies the lowest person id's", () => {
    const people = [
      { id: 1, name: "Person One", is_primary_user: true },
      { id: 2, name: "Person Two", is_primary_user: false },
      { id: 3, name: "Person Three", is_primary_user: false },
    ];
    const old = [
      {
        id: 31,
        person_id: 3,
        projection_year: 2040,
        override_monthly_budget: "6000.00",
      },
      {
        id: 32,
        person_id: 2,
        projection_year: 2040,
        override_monthly_budget: "7000.00",
      },
    ];
    const r = BUDGET_CHANGES_CONVERTER.convert(
      backup([PROFILES[0]!], old, people),
    );
    expect(
      r.inserts
        ?.filter((i) => i.table === NEW)
        .map((i) => i.row["override_monthly_budget"]),
    ).toEqual(["7000.00"]);
  });

  it("copies nothing and deletes nothing with no Retirement Profile, and writes the marker", () => {
    const r = BUDGET_CHANGES_CONVERTER.convert(backup([]));
    expect(r.inserts).toEqual([MARKER]);
    expect(r).not.toHaveProperty("deletes");
    expect(r.notes).toEqual([
      "budget changes copied: 0 (3 years onto each of 0 Retirement profiles)",
      NOTES[1],
      "budget changes left in retirement_budget_overrides, unread: 4 (not copied: 4, of them without a readable year or amount: 0)",
    ]);
  });

  it("writes nothing without old rows", () => {
    expect(BUDGET_CHANGES_CONVERTER.convert(backup(PROFILES, []))).toEqual({
      updates: [],
      notes: [],
    });
  });

  it("a backup from before the tag restores converted", () => {
    const before = TAGS[TAGS.indexOf(TAG) - 1]!;
    const { retirement_budget_changes: _, ...stored } = backup();
    const { tables } = transformBackupToCurrentSchema(
      stored,
      before,
      TAGS.at(-1)!,
    );
    expect(changes(tables)).toEqual(AFTER);
    expect(oldIds(tables)).toEqual(OLD_ROWS.map((r) => r.id));
  });
});
