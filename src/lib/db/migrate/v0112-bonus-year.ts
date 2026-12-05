/** The bonus-year tag, live and on restore: a Salary Profile entry's set
 *  bonus stored as an amount alone gets the household's year on upgrade
 *  day beside it, as `{ amount, year }`. */
// No import from migration-converters.ts, which registers this one.
import {
  isRow,
  jsonObject,
  parsedJson,
  type ConverterContext,
  type Row,
  type Update,
} from "./converter-rows";
import { isValidTimeZone } from "../../utils/time-zone";

/** The bonus-year tag. */
export const BONUS_YEAR_TAG = "0029_v0112_bonus_year";

/** The household zone setting's key (SK_HOUSEHOLD_TIMEZONE, as of this tag). */
const HOUSEHOLD_TIMEZONE_KEY = "household_timezone";

/** The household's zone: its setting when Intl knows it (JSON text or the
 *  bare name, as a backup holds it), else undefined (the process zone, as
 *  applyHouseholdTimeZone falls back). */
function householdZone(settings: readonly unknown[] | undefined) {
  const row = (settings ?? [])
    .filter(isRow)
    .find((s) => s["key"] === HOUSEHOLD_TIMEZONE_KEY);
  if (!row) return undefined;
  return [parsedJson(row["value"]), row["value"]].find(isValidTimeZone);
}

/** `day`'s year in `zone`, or in the process zone when there is none. */
function yearIn(day: Date, zone: string | undefined): number {
  if (!zone) return day.getFullYear();
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
  }).format(day);
  return Number(year);
}

/** A set bonus stored as an amount alone: a finite number, zero or more. */
const isBareAmount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;

// Gated on structure only (a set bonus that is a bare number of zero or
// more); the object it writes is never one, so a replay finds nothing. Any
// other value (an object, null, a missing key, a negative) stays as stored.
export const BONUS_YEAR_CONVERTER = {
  tables: ["salary_profiles", "app_settings"],
  runs: "afterSql",
  convert: (
    tables: Readonly<Record<string, readonly unknown[] | undefined>>,
    context: ConverterContext,
  ) => {
    const updates: Update[] = [];
    let converted = 0;
    let year: number | undefined;
    for (const profile of (tables["salary_profiles"] ?? []).filter(isRow)) {
      const salaries = jsonObject(profile["salaries"]);
      if (!salaries) continue;
      const next: Row = {};
      let changed = false;
      for (const [jobId, entry] of Object.entries(salaries)) {
        const bonus = isRow(entry) ? entry["bonusOverride"] : undefined;
        if (!isRow(entry) || !isBareAmount(bonus)) {
          next[jobId] = entry;
          continue;
        }
        year ??= yearIn(
          context.upgradeDay(),
          householdZone(tables["app_settings"]),
        );
        next[jobId] = {
          ...entry,
          // The amount as stored: the entry read rounds it to the cent.
          bonusOverride: { amount: bonus, year },
        };
        changed = true;
        converted++;
      }
      if (changed)
        updates.push({
          table: "salary_profiles",
          id: Number(profile["id"]),
          set: { salaries: next },
        });
    }
    return {
      updates,
      notes: [
        year === undefined
          ? "0 set bonuses needed a year"
          : `${converted} set bonuses in ${updates.length} Salary Profiles given the year ${year}`,
      ],
    };
  },
} as const;
