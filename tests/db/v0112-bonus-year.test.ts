/**
 * The bonus-year tag (v0112-bonus-year.ts) as the restore step runs it: a set bonus stored as an
 * amount alone gets the household's year on the upgrade (or restore) day beside it; every other
 * value stays as stored, and a replay writes nothing. Invented amounts only.
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  BONUS_YEAR_CONVERTER,
  BONUS_YEAR_TAG,
} from "@/lib/db/migrate/v0112-bonus-year";
import { tagConverters } from "@/lib/db/migrate/migration-converters";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import { transformFromSource } from "@/lib/db/backup/restore-source";
import { checkSalaryEntries } from "@/lib/db/stored-salary-entries";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";
import { expectRestoreReplaySafe } from "./converter-replay";
import { complete } from "./salary-entries-cases";

type Tables = Record<string, Record<string, unknown>[]>;
const TAGS = pgJournal.entries.map((e) => e.tag);

/** Mid-year, so no zone moves its year. */
const UPGRADE_DAY = new Date("2027-06-15T12:00:00Z");

/** Each profile's stored entries before, and after the tag on UPGRADE_DAY. */
const PROFILES = [
  {
    id: 1,
    before: {
      "1": complete({ bonusOverride: 5_000 }),
      "2": complete({ bonusOverride: null }),
    },
    after: {
      "1": complete({ bonusOverride: { amount: 5_000, year: 2027 } }),
      "2": complete({ bonusOverride: null }),
    },
  },
  // Already grouped, a missing key, a negative (left for the read to name), zero.
  {
    id: 2,
    before: {
      "3": complete({ bonusOverride: { amount: 7_500, year: 2025 } }),
      "4": (({ bonusOverride: _, ...rest }) => rest)(complete()),
      "5": complete({ bonusOverride: -1 }),
      "6": complete({ bonusOverride: 0 }),
    },
    after: {
      "3": complete({ bonusOverride: { amount: 7_500, year: 2025 } }),
      "4": (({ bonusOverride: _, ...rest }) => rest)(complete()),
      "5": complete({ bonusOverride: -1 }),
      "6": complete({ bonusOverride: { amount: 0, year: 2027 } }),
    },
  },
  { id: 3, before: {}, after: {} },
];

const backup = (text = false, zone?: unknown): Tables => ({
  salary_profiles: PROFILES.map((c) => ({
    id: c.id,
    name: `Invented ${c.id}`,
    salaries: text ? JSON.stringify(c.before) : structuredClone(c.before),
  })),
  app_settings:
    zone === undefined
      ? []
      : [{ id: 1, key: "household_timezone", value: zone }],
});

const salariesOf = (t: Record<string, unknown[]>) =>
  (t["salary_profiles"] ?? []).map((r) => {
    const v = (r as Record<string, unknown>)["salaries"];
    if (typeof v !== "string") return v;
    const parsed: unknown = JSON.parse(v);
    return parsed;
  });

/** The converter run on `day` over one profile holding a bare 1,000. */
function yearOn(day: Date, settings: Record<string, unknown>[]) {
  const r = BONUS_YEAR_CONVERTER.convert(
    {
      salary_profiles: [
        { id: 1, salaries: { "1": complete({ bonusOverride: 1_000 }) } },
      ],
      app_settings: settings,
    },
    {
      encryptionKey: () => {
        throw new Error("asked for a key");
      },
      upgradeDay: () => day,
    },
  );
  const set = r.updates[0]?.set["salaries"] as Record<
    string,
    { bonusOverride: { year: number } }
  >;
  return set["1"]?.bonusOverride.year;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("the bonus-year tag", () => {
  it("is the journal's tag after the raise-rate tag in both dialects, its converter after the SQL", () => {
    expect(TAGS.indexOf(BONUS_YEAR_TAG)).toBe(
      TAGS.indexOf("0028_v0112_retirement_raise_rate") + 1,
    );
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
    expect(tagConverters(BONUS_YEAR_TAG)).toEqual([BONUS_YEAR_CONVERTER]);
    expect(BONUS_YEAR_CONVERTER.runs).toBe("afterSql");
    expect("rowCounts" in BONUS_YEAR_CONVERTER).toBe(false);
  });

  it.each([
    ["JSON values", false],
    ["JSON text", true],
  ])(
    "gives each bare set bonus the upgrade day's year (%s); a replay, twice, writes nothing",
    (_, text) => {
      const tables = expectRestoreReplaySafe(
        BONUS_YEAR_CONVERTER,
        backup(text),
        UPGRADE_DAY,
      );
      expect(salariesOf(tables)).toEqual(PROFILES.map((c) => c.after));
      // A replay a year later still finds nothing to write.
      expect(
        expectRestoreReplaySafe(
          BONUS_YEAR_CONVERTER,
          tables,
          new Date("2028-06-15T12:00:00Z"),
        ),
      ).toBe(tables);
      expect(salariesOf(tables)).toEqual(PROFILES.map((c) => c.after));
    },
  );

  it("refuses to guess a year when its caller passes no upgrade day", () => {
    expect(() =>
      expectRestoreReplaySafe(BONUS_YEAR_CONVERTER, backup()),
    ).toThrow("passed none");
  });

  it("notes the count, the profiles and the year, and writes only the profiles it changes", () => {
    const r = BONUS_YEAR_CONVERTER.convert(backup(), {
      encryptionKey: () => Buffer.alloc(0),
      upgradeDay: () => UPGRADE_DAY,
    });
    expect(r.updates.map((u) => u.id)).toEqual([1, 2]);
    expect(r.notes).toEqual([
      "2 set bonuses in 2 Salary Profiles given the year 2027",
    ]);
  });

  it("with no bare set bonus, writes nothing and never reads the clock", () => {
    const r = BONUS_YEAR_CONVERTER.convert(
      { salary_profiles: [{ id: 1, salaries: { "1": complete() } }] },
      {
        encryptionKey: () => Buffer.alloc(0),
        upgradeDay: () => {
          throw new Error("read the clock");
        },
      },
    );
    expect(r.updates).toEqual([]);
    expect(r.notes).toEqual(["0 set bonuses needed a year"]);
  });

  it("reads the year in the household's zone, as JSON text or the bare name; else the process zone", () => {
    // 2026-12-31 20:00 UTC is already 2027 in Tokyo and still 2026 in Los Angeles.
    const day = new Date("2026-12-31T20:00:00Z");
    const zone = (value: unknown) => [
      { id: 1, key: "household_timezone", value },
    ];
    expect(yearOn(day, zone(JSON.stringify("Asia/Tokyo")))).toBe(2027);
    expect(yearOn(day, zone("Asia/Tokyo"))).toBe(2027);
    expect(yearOn(day, zone(JSON.stringify("America/Los_Angeles")))).toBe(2026);
    expect(yearOn(day, zone("Not/AZone"))).toBe(day.getFullYear());
    expect(yearOn(day, [])).toBe(day.getFullYear());
  });

  // Restored on UPGRADE_DAY (2027): a backup exported in December 2025 keeps its bonus as 2025's.
  it.each([
    ["export", "2025-12-20T18:00:00Z", undefined, 2025],
    ["saved version", new Date("2025-12-20T18:00:00Z"), undefined, 2025],
    ["export, household zone", "2025-12-31T20:00:00Z", "Asia/Tokyo", 2026],
    ["no export time: restore day", undefined, undefined, 2027],
    ["unreadable export time: restore day", "not a time", undefined, 2027],
    ["non-ISO export time: restore day", "12/20/2025", undefined, 2027],
    ["exported after the restore", "2028-03-01T00:00:00Z", undefined, 2027],
  ])(
    "a backup from the tag before restores with its year (%s), and the entry reads",
    (_, madeAt, zone, year) => {
      vi.useFakeTimers({ toFake: ["Date"], now: UPGRADE_DAY });
      const before = TAGS[TAGS.indexOf(BONUS_YEAR_TAG) - 1]!;
      // Profile 1 only: the stored-JSON tag's entry check refuses profile 2's negative and missing key.
      const { tables } = transformFromSource(
        {
          ...backup(false, zone),
          salary_profiles: backup()["salary_profiles"]!.slice(0, 1),
        },
        { from: before, to: TAGS.at(-1)! },
        undefined,
        madeAt,
      );
      const [first] = salariesOf(tables) as Record<string, unknown>[];
      const read = checkSalaryEntries({ id: 1, salaries: first as never });
      expect(read.salaries["1"]?.bonusOverride).toEqual({
        amount: 5_000,
        year,
      });
    },
  );

  it("a set bonus that already holds its year restores as stored", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: UPGRADE_DAY });
    const at: Tables = {
      salary_profiles: [
        {
          id: 1,
          name: "Invented",
          salaries: {
            "1": complete({ bonusOverride: { amount: 3_000, year: 2024 } }),
          },
        },
      ],
    };
    // From the tag before, so the whole restore step runs over it.
    const before = TAGS[TAGS.indexOf(BONUS_YEAR_TAG) - 1]!;
    const { tables } = transformBackupToCurrentSchema(
      structuredClone(at),
      before,
      TAGS.at(-1)!,
    );
    expect(salariesOf(tables)).toEqual([at["salary_profiles"]![0]!.salaries]);
  });
});
