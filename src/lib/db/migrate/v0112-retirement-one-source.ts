/** The retirement one-source tag, live and on restore: an empty per-person
 *  Rule of 55 setting takes the value the engine read for it, before the
 *  settings table's copy goes. */
// No import from migration-converters.ts, which registers this one.
import {
  asBool,
  isEmpty,
  isRow,
  type Row,
  type Update,
} from "./converter-rows";

/** The retirement one-source tag. */
export const RETIREMENT_ONE_SOURCE_TAG = "0026_v0112_retirement_one_source";

const SETTINGS = "retirement_settings";
const PERSON_ROWS = "retirement_profile_people";
const RULE_OF_55 = "rule_of_55_override";

/** The settings columns the tag drops. */
const DROPPED_COLUMNS = ["raises_during_retirement", RULE_OF_55] as const;

const rowsOf = (
  tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  table: string,
) => (tables[table] ?? []).filter(isRow);

/** The primary person's id as the engine picks it: the first person (by id)
 *  marked primary, else the first person. */
function primaryPersonId(people: readonly Row[]): unknown {
  const byId = [...people].sort((a, b) => Number(a["id"]) - Number(b["id"]));
  return (byId.find((p) => asBool(p["is_primary_user"]) === true) ?? byId[0])?.[
    "id"
  ];
}

/** Each profile's household settings row, as `pickProfileSettingsRow` picks
 *  it: the primary person's row, else the lowest person id's. */
function householdRows(settings: readonly Row[], primary: unknown) {
  const byProfile = new Map<unknown, Row>();
  for (const s of settings) {
    const held = byProfile.get(s["profile_id"]);
    const better =
      !held ||
      (held["person_id"] !== primary &&
        (s["person_id"] === primary ||
          Number(s["person_id"]) < Number(held["person_id"])));
    if (better) byProfile.set(s["profile_id"], s);
  }
  return byProfile;
}

/** An "off" read that has no per-person row to move to, so it reads the
 *  computed status after the tag: a settings row with no profile, and a
 *  person with no per-person row in a profile whose household row is off. */
function lostOffNotes(
  tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  household: ReadonlyMap<unknown, Row>,
  personRows: readonly Row[],
): string[] {
  const isOff = (r: Row | undefined) => asBool(r?.[RULE_OF_55]) === false;
  const noProfile = rowsOf(tables, SETTINGS).filter(
    (s) => isEmpty(s["profile_id"]) && isOff(s),
  ).length;
  let noRow = 0;
  for (const [profileId, row] of household) {
    if (!isOff(row)) continue;
    for (const p of rowsOf(tables, "people"))
      if (
        !personRows.some(
          (r) => r["profile_id"] === profileId && r["person_id"] === p["id"],
        )
      )
        noRow++;
  }
  return noProfile + noRow === 0
    ? []
    : [
        `${noProfile} settings rows with no profile and ${noRow} people with no per-person row read Rule of 55 off; they now read the computed status`,
      ];
}

// Gated on structure: an empty per-person setting in a profile whose
// household row still holds the column. After the SQL the column is gone,
// so a replay writes nothing.
export const RETIREMENT_ONE_SOURCE_CONVERTER = {
  tables: ["people", SETTINGS, PERSON_ROWS],
  runs: "beforeSql",
  convert: (
    tables: Readonly<Record<string, readonly unknown[] | undefined>>,
  ) => {
    const settings = rowsOf(tables, SETTINGS).filter(
      (s) => !isEmpty(s["profile_id"]),
    );
    const household = householdRows(
      settings,
      primaryPersonId(rowsOf(tables, "people")),
    );
    const updates: Update[] = [];
    let off = 0;
    const personRows = rowsOf(tables, PERSON_ROWS);
    for (const row of personRows) {
      if (!isEmpty(row[RULE_OF_55])) continue;
      const value = asBool(household.get(row["profile_id"])?.[RULE_OF_55]);
      if (value === null) continue;
      if (!value) off++;
      updates.push({
        table: PERSON_ROWS,
        id: Number(row["id"]),
        set: { [RULE_OF_55]: value },
      });
    }
    return {
      updates,
      notes: [
        `${updates.length} per-person Rule of 55 settings filled from the household row, ${off} of them off`,
        ...lostOffNotes(tables, household, personRows),
      ],
    };
  },
} as const;

/** The tag's entry for MIGRATION_CONVERTERS. */
export const RETIREMENT_ONE_SOURCE_CONVERTERS = {
  [RETIREMENT_ONE_SOURCE_TAG]: RETIREMENT_ONE_SOURCE_CONVERTER,
} as const;

/** Restore, after every converter has read them: an older backup's settings
 *  rows lose the columns the tag drops. */
export function dropRetirementSettingsCopies(
  tables: Record<string, unknown[]>,
): void {
  for (const row of (tables[SETTINGS] ?? []).filter(isRow))
    for (const column of DROPPED_COLUMNS) delete row[column];
}
