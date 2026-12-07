/**
 * The Retirement budget tag (v0112-retirement-budget.ts) as the restore step
 * runs it: the three app settings the Retirement page sent as the
 * Retirement budget go onto every Retirement Profile, read as the page wrote
 * them, and are deleted; a replay writes nothing.
 */
import { describe, it, expect } from "vitest";
import {
  RETIREMENT_BUDGET_CONVERTER,
  RETIREMENT_BUDGET_KEYS,
  RETIREMENT_BUDGET_TAG,
} from "@/lib/db/migrate/v0112-retirement-budget";
import { tagConverters } from "@/lib/db/migrate/migration-converters";
import { transformBackupToCurrentSchema } from "@/lib/db/backup/backup-transforms";
import pgJournal from "../../drizzle/meta/_journal.json";
import sqliteJournal from "../../drizzle-sqlite/meta/_journal.json";
import { expectRestoreReplaySafe } from "./converter-replay";
import {
  AFTER,
  BUDGET_PROFILES,
  OTHER_SETTING,
  PROFILES,
  SETTINGS,
  TAG,
} from "./retirement-budget-cases";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
const TAGS = pgJournal.entries.map((e) => e.tag);

/** A backup's rows as stored before the tag. */
const backup = (settings: Row[] = SETTINGS): Tables => ({
  budget_profiles: BUDGET_PROFILES.map((p) => ({
    id: p.id,
    name: p.name,
    column_labels: ["Lean", "Full"],
    is_active: p.id === 1,
  })),
  retirement_profiles: PROFILES.map((p) => ({ id: p.id, name: p.name })),
  app_settings: [OTHER_SETTING, ...settings],
});

/** Each Retirement Profile's three columns, as numbers. */
const budgets = (t: Record<string, unknown[]>) =>
  (t["retirement_profiles"] as Row[]).map((p) => ({
    budgetProfileId: p["retirement_budget_profile_id"] ?? null,
    column: p["retirement_budget_column"] ?? null,
    amount:
      p["retirement_budget_amount"] == null
        ? null
        : Number(p["retirement_budget_amount"]),
  }));
const keysLeft = (t: Record<string, unknown[]>) =>
  (t["app_settings"] as Row[]).map((s) => s["key"]);

describe("the Retirement budget tag", () => {
  it("is the journal's tag after the bonus-year tag in both dialects, its converter after the SQL", () => {
    expect(RETIREMENT_BUDGET_TAG).toBe(TAG);
    expect(TAGS.indexOf(TAG)).toBe(TAGS.indexOf("0029_v0112_bonus_year") + 1);
    expect(sqliteJournal.entries.map((e) => e.tag)).toEqual(TAGS);
    expect(tagConverters(TAG)).toEqual([RETIREMENT_BUDGET_CONVERTER]);
    expect(RETIREMENT_BUDGET_CONVERTER.runs).toBe("afterSql");
    expect(SETTINGS.map((s) => s.key)).toEqual([...RETIREMENT_BUDGET_KEYS]);
  });

  it("puts the settings on every profile and deletes them, and a replay writes nothing", () => {
    const tables = expectRestoreReplaySafe(
      RETIREMENT_BUDGET_CONVERTER,
      backup(),
    );
    expect(budgets(tables)).toEqual(PROFILES.map(() => AFTER));
    expect(keysLeft(tables)).toEqual([OTHER_SETTING.key]);
  });

  it("counts what it wrote", () => {
    const r = RETIREMENT_BUDGET_CONVERTER.convert(backup());
    expect(r.updates.map((u) => u.id)).toEqual(PROFILES.map((p) => p.id));
    expect(r.deletes?.map((d) => d.id)).toEqual(SETTINGS.map((s) => s.id));
    expect(r.notes).toEqual([
      "2 Retirement profiles take the Retirement budget from 3 app settings, which are deleted",
    ]);
  });

  it("reads the values as the page did: a digit-text id, a $0 amount, an empty amount", () => {
    const [profileKey, columnKey, amountKey] = RETIREMENT_BUDGET_KEYS;
    const read = (settings: Row[]) =>
      budgets(
        expectRestoreReplaySafe(RETIREMENT_BUDGET_CONVERTER, backup(settings)),
      )[0];
    expect(
      read([
        { id: 11, key: profileKey, value: "2" },
        { id: 13, key: amountKey, value: "0" },
      ]),
    ).toEqual({ budgetProfileId: 2, column: null, amount: 0 });
    expect(
      read([
        { id: 12, key: columnKey, value: 0 },
        { id: 13, key: amountKey, value: "" },
      ]),
    ).toEqual({ budgetProfileId: null, column: 0, amount: null });
    expect(
      read([
        { id: 12, key: columnKey, value: 1 },
        { id: 13, key: amountKey, value: null },
      ]),
    ).toEqual({ budgetProfileId: null, column: 1, amount: null });
    // More than numeric(14,2) holds is left out, not written.
    expect(
      read([
        { id: 12, key: columnKey, value: 1 },
        { id: 13, key: amountKey, value: "1000000000000" },
      ]),
    ).toEqual({ budgetProfileId: null, column: 1, amount: null });
    // SQLite's JSON text of a string and of null.
    expect(
      read([
        { id: 11, key: profileKey, value: '"2"' },
        { id: 13, key: amountKey, value: '"90000"' },
      ]),
    ).toEqual({ budgetProfileId: 2, column: null, amount: 90_000 });
    expect(
      read([
        { id: 12, key: columnKey, value: "1" },
        { id: 13, key: amountKey, value: "null" },
      ]),
    ).toEqual({ budgetProfileId: null, column: 1, amount: null });
  });

  it("reads a typed $0 as typed, a number 0 included; only an empty value is none", () => {
    const [, columnKey, amountKey] = RETIREMENT_BUDGET_KEYS;
    const amount = (value: unknown) =>
      budgets(
        expectRestoreReplaySafe(
          RETIREMENT_BUDGET_CONVERTER,
          backup([
            { id: 12, key: columnKey, value: 1 },
            { id: 13, key: amountKey, value },
          ]),
        ),
      )[0]?.amount;
    expect(amount(0)).toBe(0);
    expect(amount("0")).toBe(0);
    expect(amount('"0"')).toBe(0);
    expect(amount("")).toBeNull();
    expect(amount('""')).toBeNull();
    expect(amount(null)).toBeNull();
    expect(amount(undefined)).toBeNull();
    expect(amount(" 1500.5 ")).toBe(1500.5);
  });

  it("leaves out an amount that isn't a plain number or that rounds past what numeric(14,2) holds, with a note", () => {
    const [, columnKey, amountKey] = RETIREMENT_BUDGET_KEYS;
    const settings = (value: unknown) =>
      backup([
        { id: 12, key: columnKey, value: 1 },
        { id: 13, key: amountKey, value },
      ]);
    for (const value of [
      "12abc",
      [5],
      false,
      Number.NaN,
      999_999_999_999.996,
    ]) {
      const tables = settings(value);
      const r = RETIREMENT_BUDGET_CONVERTER.convert(tables);
      expect(r.notes).toContain(
        "Retirement budget setting left out: an amount that isn't a number",
      );
      const out = expectRestoreReplaySafe(RETIREMENT_BUDGET_CONVERTER, tables);
      expect(budgets(out)[0]?.amount).toBeNull();
    }
  });

  it("leaves out what the page couldn't have used, with a note, and still deletes the settings", () => {
    const [profileKey, columnKey, amountKey] = RETIREMENT_BUDGET_KEYS;
    const tables = backup([
      { id: 11, key: profileKey, value: 99 },
      { id: 12, key: columnKey, value: -1 },
      { id: 13, key: amountKey, value: "lots" },
    ]);
    const r = RETIREMENT_BUDGET_CONVERTER.convert(tables);
    expect(r.updates).toEqual([]);
    expect(r.deletes).toHaveLength(3);
    expect(r.notes).toEqual([
      "0 Retirement profiles take the Retirement budget from 3 app settings, which are deleted",
      "Retirement budget setting left out: a Budget Profile that no longer exists, and its column (today's Budget)",
      "Retirement budget setting left out: an amount that isn't a number",
    ]);
  });

  it("drops the column of a pick naming a gone Budget Profile, as deleting a profile does, and keeps the amount", () => {
    const [profileKey, columnKey, amountKey] = RETIREMENT_BUDGET_KEYS;
    const tables = backup([
      { id: 11, key: profileKey, value: 99 },
      { id: 12, key: columnKey, value: 1 },
      { id: 13, key: amountKey, value: "90000" },
    ]);
    const { notes } = RETIREMENT_BUDGET_CONVERTER.convert(tables);
    const out = expectRestoreReplaySafe(RETIREMENT_BUDGET_CONVERTER, tables);
    expect(budgets(out)).toEqual(
      PROFILES.map(() => ({
        budgetProfileId: null,
        column: null,
        amount: 90_000,
      })),
    );
    expect(keysLeft(out)).toEqual([OTHER_SETTING.key]);
    expect(notes).toEqual([
      "2 Retirement profiles take the Retirement budget from 3 app settings, which are deleted",
      "Retirement budget setting left out: a Budget Profile that no longer exists, and its column (today's Budget)",
    ]);
  });

  it("reads a Budget Profile id that isn't a whole number as a gone profile: no profile, no column, a note", () => {
    const [profileKey, columnKey, amountKey] = RETIREMENT_BUDGET_KEYS;
    for (const value of ["abc", "2.0", true, '"abc"']) {
      const tables = backup([
        { id: 11, key: profileKey, value },
        { id: 12, key: columnKey, value: 1 },
        { id: 13, key: amountKey, value: "90000" },
      ]);
      const { notes } = RETIREMENT_BUDGET_CONVERTER.convert(tables);
      const out = expectRestoreReplaySafe(RETIREMENT_BUDGET_CONVERTER, tables);
      expect(budgets(out)[0]).toEqual({
        budgetProfileId: null,
        column: null,
        amount: 90_000,
      });
      expect(notes).toContain(
        "Retirement budget setting left out: a Budget Profile id that isn't a whole number, and its column (today's Budget)",
      );
    }
  });

  it("leaves out a column below 0 or past what an integer column holds, with a note", () => {
    const [, columnKey] = RETIREMENT_BUDGET_KEYS;
    for (const [value, note] of [
      [-1, "a column below 0"],
      [2_147_483_648, "a column past what an integer column holds"],
    ] as const) {
      const r = RETIREMENT_BUDGET_CONVERTER.convert(
        backup([{ id: 12, key: columnKey, value }]),
      );
      expect(r.updates).toEqual([]);
      expect(r.deletes).toHaveLength(1);
      expect(r.notes).toContain(`Retirement budget setting left out: ${note}`);
    }
  });

  it("writes nothing without the settings", () => {
    const r = RETIREMENT_BUDGET_CONVERTER.convert(backup([]));
    expect(r).toEqual({ updates: [], notes: [] });
  });

  it("a backup from before the tag restores converted", () => {
    const before = TAGS[TAGS.indexOf(TAG) - 1]!;
    const { tables } = transformBackupToCurrentSchema(
      backup(),
      before,
      TAGS.at(-1)!,
    );
    expect(budgets(tables)).toEqual(PROFILES.map(() => AFTER));
    expect(keysLeft(tables)).toEqual([OTHER_SETTING.key]);
  });
});
