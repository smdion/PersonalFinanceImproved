/** Invented rows for the retirement one-source tag: a per-person Rule of 55
 *  setting left empty takes the value the engine read through it, the
 *  profile's household settings row's (the primary person's row, else the
 *  lowest person id's); a set one stays; a profile with no settings row
 *  leaves it empty. */

export const TAG = "0026_v0112_retirement_one_source";

/** Person 72 is the primary; 71 has the lowest id. */
export const PEOPLE = [
  { id: 71, name: "Invented Saver", primary: false },
  { id: 72, name: "Invented Planner", primary: true },
  { id: 73, name: "Invented Partner", primary: false },
  // No per-person row anywhere: profile A's "off" has nowhere to go.
  { id: 74, name: "Invented Newcomer", primary: false },
] as const;

export const PROFILES = [
  { id: 41, name: "Invented Profile A" },
  { id: 42, name: "Invented Profile B" },
  { id: 43, name: "Invented Profile C" },
] as const;

/** Settings rows with their stored Rule of 55 column. */
export const SETTINGS = [
  // Profile A: the primary's row (off) is the household row.
  { id: 701, profileId: 41, personId: 71, ruleOf55: true },
  { id: 702, profileId: 41, personId: 72, ruleOf55: false },
  // Profile B: no primary row, so the lowest person id's (on).
  { id: 703, profileId: 42, personId: 71, ruleOf55: true },
  // No profile, in an install that has profiles: the engine never read it,
  // so no note counts it (tag 0027 carries a no-profile install's "off").
  { id: 704, profileId: null, personId: 74, ruleOf55: false },
] as const;

/** The converter's notes: what it filled, and the "off" read it can't
 *  move (person 74 in profile A). */
export const NOTES = [
  "3 per-person Rule of 55 settings filled from the household row, 2 of them off",
  "1 people with no per-person row read Rule of 55 off; they now read the computed status",
];

export type PersonRowCase = {
  readonly id: number;
  readonly profileId: number;
  readonly personId: number;
  readonly before: boolean | null;
  readonly after: boolean | null;
};

export const PERSON_ROWS: readonly PersonRowCase[] = [
  // Empty: the household row's off, the primary's own and another's alike.
  { id: 801, profileId: 41, personId: 71, before: null, after: false },
  { id: 802, profileId: 41, personId: 72, before: null, after: false },
  // Set: stays as stored.
  { id: 803, profileId: 41, personId: 73, before: true, after: true },
  // Profile B's household row is person 71's (on).
  { id: 804, profileId: 42, personId: 72, before: null, after: true },
  { id: 805, profileId: 42, personId: 73, before: false, after: false },
  // Profile C has no settings row: nothing was read, it stays empty.
  { id: 806, profileId: 43, personId: 71, before: null, after: null },
];

/** The per-person rows the converter writes. */
export const WRITTEN = [801, 802, 804];
