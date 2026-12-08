/** Invented rows for the retirement raise-rate tag: each person in a
 *  profile with a settings row gets a per-person row, and every per-person
 *  row holds the raise rate the engine read for that person (their own
 *  settings row's in the profile, else the profile's household row's). */

export const TAG = "0028_v0112_retirement_raise_rate";

/** Person 82 is the primary; 81 has the lowest id. */
export const PEOPLE = [
  { id: 81, name: "Invented Saver", primary: false },
  { id: 82, name: "Invented Planner", primary: true },
  { id: 83, name: "Invented Partner", primary: false },
  // No row anywhere: gets one in each profile with a settings row.
  { id: 84, name: "Invented Newcomer", primary: false },
] as const;

export const PROFILES = [
  { id: 51, name: "Invented Profile A" },
  { id: 52, name: "Invented Profile B" },
  { id: 53, name: "Invented Profile C" },
] as const;

/** Settings rows with their ages, stored raise rate and Rule of 55 copy. */
export const SETTINGS = [
  // Profile A: the primary's row is the household row, Rule of 55 off.
  {
    id: 901,
    profileId: 51,
    personId: 81,
    age: 62,
    end: 92,
    rate: "0.05",
    rule55: true,
  },
  {
    id: 902,
    profileId: 51,
    personId: 82,
    age: 65,
    end: 95,
    rate: "0.03",
    rule55: false,
  },
  // Profile B: no primary row, so the lowest person id's.
  {
    id: 903,
    profileId: 52,
    personId: 81,
    age: 60,
    end: 90,
    rate: "0.04",
    rule55: true,
  },
  // No profile: no per-person row can hold its rate.
  {
    id: 904,
    profileId: null,
    personId: 84,
    age: 61,
    end: 91,
    rate: "0.02",
    rule55: false,
  },
] as const;

export type PersonRowCase = {
  readonly id: number;
  readonly profileId: number;
  readonly personId: number;
  readonly before: string | null;
  readonly after: string | null;
};

export const PERSON_ROWS: readonly PersonRowCase[] = [
  // Empty: the person's own settings row in the profile.
  { id: 1001, profileId: 51, personId: 81, before: null, after: "0.05" },
  // A stale copy the engine never read: replaced by the own row's.
  { id: 1002, profileId: 51, personId: 82, before: "0.07", after: "0.03" },
  // No own settings row: the household row's, already stored.
  {
    id: 1003,
    profileId: 51,
    personId: 83,
    before: "0.030000",
    after: "0.030000",
  },
  // Profile B: no own row, so the household row's (person 81's).
  { id: 1004, profileId: 52, personId: 82, before: null, after: "0.04" },
  // Profile C has no settings row: nothing was read, it stays empty.
  { id: 1005, profileId: 53, personId: 81, before: null, after: null },
];

/** The per-person rows the converter updates. */
export const WRITTEN = [1001, 1002, 1004];

/** The rows it adds: (profile, person) → ages, raise rate and Rule of 55,
 *  each what the engine read (the household row's ages and Rule of 55, so
 *  person 84 keeps profile A's "off"; the rate as above). */
export const ADDED = [
  {
    profileId: 51,
    personId: 84,
    age: 65,
    end: 95,
    rate: "0.03",
    rule55: false,
  },
  {
    profileId: 52,
    personId: 81,
    age: 60,
    end: 90,
    rate: "0.04",
    rule55: true,
  },
  {
    profileId: 52,
    personId: 83,
    age: 60,
    end: 90,
    rate: "0.04",
    rule55: true,
  },
  {
    profileId: 52,
    personId: 84,
    age: 60,
    end: 90,
    rate: "0.04",
    rule55: true,
  },
] as const;

export const NOTES = [
  "4 per-person retirement rows added (1 for a person with a settings row of their own), 2 raise rates filled and 1 replaced from the settings rows",
  "1 settings rows with no profile lose their raise rate",
];
