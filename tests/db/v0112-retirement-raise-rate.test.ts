/**
 * The retirement raise-rate tag (v0112-retirement-raise-rate.ts) as the
 * restore step runs it: every person in a profile with a settings row has a
 * per-person row holding the raise rate the engine read (an added row also
 * the household row's Rule of 55 setting), a replay writes nothing, and a
 * restored settings row loses the raise-rate and Rule of 55 columns.
 */
import { describe, it, expect } from "vitest";
import {
  RETIREMENT_RAISE_RATE_CONVERTER,
  RETIREMENT_RAISE_RATE_TAG,
} from "@/lib/db/migrate/v0112-retirement-raise-rate";
import { tagConverters } from "@/lib/db/migrate/migration-converters";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";
import { expectRestoreReplaySafe } from "./converter-replay";
import {
  ADDED,
  NOTES,
  PEOPLE,
  PERSON_ROWS,
  PROFILES,
  SETTINGS,
  TAG,
  WRITTEN,
} from "./retirement-raise-rate-cases";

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
    retirement_age: s.age,
    end_age: s.end,
    salary_annual_increase: s.rate,
    rule_of_55_override: s.rule55,
  })),
  retirement_profile_people: PERSON_ROWS.map((r) => ({
    id: r.id,
    profile_id: r.profileId,
    person_id: r.personId,
    retirement_age: 60,
    end_age: 95,
    salary_annual_increase: r.before,
  })),
});

type Row = Record<string, unknown>;
const personRowsOf = (t: Record<string, unknown[]>) =>
  (t["retirement_profile_people"] ?? []) as Row[];

/** Each case's stored raise rate, by id. */
const rates = (t: Record<string, unknown[]>) =>
  PERSON_ROWS.map(
    (c) =>
      personRowsOf(t).find((r) => r["id"] === c.id)?.["salary_annual_increase"],
  );

/** The rows the tag added, as (profile, person, ages, rate, Rule of 55). */
const added = (t: Record<string, unknown[]>) =>
  personRowsOf(t)
    .filter((r) => !PERSON_ROWS.some((c) => c.id === r["id"]))
    .map((r) => ({
      profileId: r["profile_id"],
      personId: r["person_id"],
      age: r["retirement_age"],
      end: r["end_age"],
      rate: r["salary_annual_increase"],
      rule55: r["rule_of_55_override"],
    }))
    .sort(
      (a, b) =>
        Number(a.profileId) - Number(b.profileId) ||
        Number(a.personId) - Number(b.personId),
    );

describe("the retirement raise-rate tag", () => {
  it("is the journal's tag after the first-profile tag in both dialects, its converter before the SQL", () => {
    expect(RETIREMENT_RAISE_RATE_TAG).toBe(TAG);
    expect(TAGS.indexOf(TAG)).toBe(
      TAGS.indexOf("0027_v0112_first_retirement_profile") + 1,
    );
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
    expect(tagConverters(TAG)).toEqual([RETIREMENT_RAISE_RATE_CONVERTER]);
    expect(RETIREMENT_RAISE_RATE_CONVERTER.runs).toBe("beforeSql");
  });

  it("adds the missing rows and sets each rate, and a replay writes nothing", () => {
    const tables = expectRestoreReplaySafe(
      RETIREMENT_RAISE_RATE_CONVERTER,
      backup(),
    );
    expect(rates(tables)).toEqual(PERSON_ROWS.map((c) => c.after));
    expect(added(tables)).toEqual(ADDED);
  });

  it("writes only the rates that differ, and counts what it did and what it can't move", () => {
    const r = RETIREMENT_RAISE_RATE_CONVERTER.convert(backup());
    expect(r.updates.map((u) => u.id)).toEqual(WRITTEN);
    expect(r.inserts).toHaveLength(ADDED.length);
    expect(r.notes).toEqual(NOTES);
  });

  it("an own settings row whose rate holds no number gives the household row's", () => {
    const tables = backup();
    const own = tables["retirement_settings"]!.find((s) => s["id"] === 901)!;
    own["salary_annual_increase"] = "abc";
    const r = RETIREMENT_RAISE_RATE_CONVERTER.convert(tables);
    expect(r.updates.find((u) => u.id === 1001)?.set).toEqual({
      salary_annual_increase: "0.03",
    });
  });

  it("a settings row with no raise-rate column (after the tag) writes nothing", () => {
    const tables = backup();
    for (const row of tables["retirement_settings"]!)
      delete row["salary_annual_increase"];
    const r = RETIREMENT_RAISE_RATE_CONVERTER.convert(tables);
    expect(r.updates).toEqual([]);
    expect(r.inserts).toBeUndefined();
  });

  it("a backup from before the tag restores converted, without the columns", () => {
    const before = TAGS[TAGS.indexOf(TAG) - 1]!;
    const { tables } = transformBackupToCurrentSchema(
      backup(),
      before,
      TAGS.at(-1)!,
    );
    expect(rates(tables)).toEqual(PERSON_ROWS.map((c) => c.after));
    expect(added(tables)).toEqual(ADDED);
    for (const row of tables["retirement_settings"]!) {
      expect(row).not.toHaveProperty("salary_annual_increase");
      expect(row).not.toHaveProperty("rule_of_55_override");
    }
  });
});
