/**
 * The retirement one-source tag (v0112-retirement-one-source.ts) as the
 * restore step runs it: an empty per-person Rule of 55 setting takes the
 * household row's value, a set one stays, a replay writes nothing, and a
 * restored settings row loses the two columns the tag drops.
 */
import { describe, it, expect } from "vitest";
import {
  RETIREMENT_ONE_SOURCE_CONVERTER,
  RETIREMENT_ONE_SOURCE_TAG,
} from "@/lib/db/migrate/v0112-retirement-one-source";
import { tagConverters } from "@/lib/db/migrate/migration-converters";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";
import { expectRestoreReplaySafe } from "./converter-replay";
import {
  NOTES,
  PEOPLE,
  PERSON_ROWS,
  PROFILES,
  SETTINGS,
  TAG,
  WRITTEN,
} from "./retirement-one-source-cases";

type Tables = Record<string, Record<string, unknown>[]>;
const TAGS = pgJournal.entries.map((e) => e.tag);

/** A backup's rows as stored before the tag. */
const backup = (): Tables => ({
  people: PEOPLE.map((p) => ({
    id: p.id,
    name: p.name,
    date_of_birth: "1980-01-01",
    is_primary_user: p.primary,
  })),
  retirement_profiles: PROFILES.map((p) => ({ id: p.id, name: p.name })),
  retirement_settings: SETTINGS.map((s) => ({
    id: s.id,
    profile_id: s.profileId,
    person_id: s.personId,
    retirement_age: 60,
    end_age: 95,
    raises_during_retirement: false,
    rule_of_55_override: s.ruleOf55,
  })),
  retirement_profile_people: PERSON_ROWS.map((r) => ({
    id: r.id,
    profile_id: r.profileId,
    person_id: r.personId,
    retirement_age: 60,
    end_age: 95,
    rule_of_55_override: r.before,
  })),
});

/** Each case's per-person Rule of 55 setting, by id. */
const personRows = (t: Record<string, unknown[]>) =>
  PERSON_ROWS.map(
    (c) =>
      (t["retirement_profile_people"] ?? []).find(
        (r) => (r as Record<string, unknown>)["id"] === c.id,
      ) as Record<string, unknown> | undefined,
  ).map((r) => r?.["rule_of_55_override"]);

describe("the retirement one-source tag", () => {
  it("is the journal's tag after the limit-value tag in both dialects, its converter before the SQL", () => {
    expect(RETIREMENT_ONE_SOURCE_TAG).toBe(TAG);
    expect(TAGS.indexOf(TAG)).toBe(TAGS.indexOf("0025_v0112_limit_value") + 1);
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
    expect(tagConverters(TAG)).toEqual([RETIREMENT_ONE_SOURCE_CONVERTER]);
    expect(RETIREMENT_ONE_SOURCE_CONVERTER.runs).toBe("beforeSql");
  });

  it("fills each empty setting from the household row, and a replay writes nothing", () => {
    const tables = expectRestoreReplaySafe(
      RETIREMENT_ONE_SOURCE_CONVERTER,
      backup(),
    );
    expect(personRows(tables)).toEqual(PERSON_ROWS.map((c) => c.after));
  });

  it("writes only the empty settings of a profile with a settings row, and counts the off reads it can't move", () => {
    const r = RETIREMENT_ONE_SOURCE_CONVERTER.convert(backup());
    expect(r.updates.map((u) => u.id)).toEqual(WRITTEN);
    expect(r.notes).toEqual(NOTES);
  });

  it("a settings row with no Rule of 55 column (after the tag) fills nothing", () => {
    const tables = backup();
    for (const row of tables["retirement_settings"]!)
      delete row["rule_of_55_override"];
    expect(RETIREMENT_ONE_SOURCE_CONVERTER.convert(tables).updates).toEqual([]);
  });

  it("a backup from before the tag restores filled, without the dropped columns", () => {
    const before = TAGS[TAGS.indexOf(TAG) - 1]!;
    const { tables } = transformBackupToCurrentSchema(
      backup(),
      before,
      TAGS.at(-1)!,
    );
    expect(personRows(tables)).toEqual(PERSON_ROWS.map((c) => c.after));
    for (const row of tables["retirement_settings"]!) {
      expect(row).not.toHaveProperty("raises_during_retirement");
      expect(row).not.toHaveProperty("rule_of_55_override");
    }
  });
});
