/** The retirement raise-rate tag, live and on restore: each person in a profile
 *  with a settings row gets a per-person row holding the raise rate (a new row,
 *  the Rule of 55 too) the engine read, before the settings copies go. */
// No import from migration-converters.ts, which registers this one.
import { asBool, isEmpty, type Row, type Update } from "./converter-rows";
import {
  householdRows,
  primaryPersonId,
  RETIREMENT_ONE_SOURCE_CONVERTERS,
  rowsOf,
} from "./v0112-retirement-one-source";

/** The retirement raise-rate tag. */
export const RETIREMENT_RAISE_RATE_TAG = "0028_v0112_retirement_raise_rate";

const SETTINGS = "retirement_settings";
const PERSON_ROWS = "retirement_profile_people";
const RAISE_RATE = "salary_annual_increase";
const RULE_OF_55 = "rule_of_55_override";

const pairKey = (profileId: unknown, personId: unknown) =>
  `${String(profileId)}:${String(personId)}`;

/** A per-person row for a person with none: the household row's ages and
 *  Rule of 55 setting (the engine read them for the person), the rate given,
 *  and nothing else set. */
const addedRow = (household: Row, personId: unknown, rate: unknown): Row => ({
  profile_id: household["profile_id"],
  person_id: personId,
  retirement_age: household["retirement_age"],
  end_age: household["end_age"],
  social_security_monthly: null,
  social_security_pia: null,
  ss_start_age: null,
  [RULE_OF_55]: asBool(household[RULE_OF_55]),
  [RAISE_RATE]: rate,
});

// Gated on structure: a household row that still holds the raise-rate
// column. After the SQL the column is gone, so a replay writes nothing.
export const RETIREMENT_RAISE_RATE_CONVERTER = {
  tables: ["people", "retirement_profiles", SETTINGS, PERSON_ROWS],
  runs: "beforeSql",
  rowCounts: { grows: [PERSON_ROWS] },
  convert: (
    tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  ) => {
    const people = [...rowsOf(tables, "people")].sort(
      (a, b) => Number(a["id"]) - Number(b["id"]),
    );
    const profiles = new Set(
      rowsOf(tables, "retirement_profiles").map((p) => p["id"]),
    );
    const settings = rowsOf(tables, SETTINGS).filter(
      (s) => !isEmpty(s["profile_id"]) && RAISE_RATE in s,
    );
    const own = new Map(
      settings.map((s) => [pairKey(s["profile_id"], s["person_id"]), s]),
    );
    const personRows = new Map(
      rowsOf(tables, PERSON_ROWS).map((r) => [
        pairKey(r["profile_id"], r["person_id"]),
        r,
      ]),
    );
    const updates: Update[] = [];
    const inserts: { table: string; row: Row }[] = [];
    let ownRowAdded = 0;
    let filled = 0;
    const households = householdRows(settings, primaryPersonId(people));
    for (const [profileId, household] of households) {
      if (!profiles.has(profileId)) continue;
      for (const person of people) {
        const key = pairKey(profileId, person["id"]);
        const ownRow = own.get(key);
        // An own rate that holds no number reads as the household row's.
        const ownRate = ownRow?.[RAISE_RATE];
        const rate = Number.isFinite(parseFloat(String(ownRate)))
          ? ownRate
          : household[RAISE_RATE];
        const row = personRows.get(key);
        if (!row) {
          if (ownRow) ownRowAdded++;
          inserts.push({
            table: PERSON_ROWS,
            row: addedRow(household, person["id"], rate),
          });
        } else if (
          !isEmpty(rate) &&
          Number(row[RAISE_RATE] ?? NaN) !== Number(rate)
        ) {
          if (isEmpty(row[RAISE_RATE])) filled++;
          updates.push({
            table: PERSON_ROWS,
            id: Number(row["id"]),
            set: { [RAISE_RATE]: rate },
          });
        }
      }
    }
    const noProfile = rowsOf(tables, SETTINGS).filter(
      (s) => isEmpty(s["profile_id"]) && RAISE_RATE in s,
    ).length;
    return {
      updates,
      ...(inserts.length > 0 && { inserts }),
      notes: [
        `${inserts.length} per-person retirement rows added (${ownRowAdded} for a person with a settings row of their own), ${filled} raise rates filled and ${updates.length - filled} replaced from the settings rows`,
        ...(noProfile > 0
          ? [`${noProfile} settings rows with no profile lose their raise rate`]
          : []),
      ],
    };
  },
} as const;

/** The retirement settings tags' entries for MIGRATION_CONVERTERS, in journal
 *  order: the one-source tag's, then this one's. */
export const RETIREMENT_TAG_CONVERTERS = {
  ...RETIREMENT_ONE_SOURCE_CONVERTERS,
  [RETIREMENT_RAISE_RATE_TAG]: RETIREMENT_RAISE_RATE_CONVERTER,
} as const;

/** Restore, after every converter has read them: an older backup's settings
 *  rows lose the raise-rate and Rule of 55 columns. */
export function dropRetirementSettingsRaiseRate(
  tables: Record<string, unknown[]>,
): void {
  for (const row of rowsOf(tables, SETTINGS)) {
    delete row[RAISE_RATE];
    delete row[RULE_OF_55];
  }
}
