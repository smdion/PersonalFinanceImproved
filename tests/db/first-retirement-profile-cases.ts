/** Invented rows for the first-retirement-profile tag: an install with
 *  settings rows but no Retirement profile gets "Current Retirement",
 *  active, holding each person's settings row, and every person a
 *  per-person row holding the values the engine read (raise rate and
 *  Rule of 55 included). */

export const TAG = "0027_v0112_first_retirement_profile";

export const PROFILE_NAME = "Current Retirement";

/** Persons 90 and 92 are both marked primary: the engine's primary is 90
 *  (the first by id), who has no settings row. 93 has none either. */
export const PEOPLE = [
  { id: 90, name: "Invented Lead", primary: true },
  { id: 91, name: "Invented Saver", primary: false },
  { id: 92, name: "Invented Planner", primary: true },
  { id: 93, name: "Invented Newcomer", primary: false },
] as const;

export type SettingsCase = {
  readonly id: number;
  readonly personId: number;
  readonly retirementAge: number;
  readonly endAge: number;
  readonly socialSecurityMonthly: string;
  readonly ssStartAge: number;
  readonly raiseRate: string;
  readonly ruleOf55: boolean;
};

/** The settings rows, none in a profile. Person 91 has two: the lower id
 *  is the one the profile takes; the other stays outside it. The household
 *  row (901) has Rule of 55 off, so 90 and 93 keep "off" too. */
export const SETTINGS: readonly SettingsCase[] = [
  {
    id: 901,
    personId: 91,
    retirementAge: 62,
    endAge: 94,
    socialSecurityMonthly: "1800.00",
    ssStartAge: 68,
    raiseRate: "0.025000",
    ruleOf55: false,
  },
  {
    id: 902,
    personId: 92,
    retirementAge: 60,
    endAge: 96,
    socialSecurityMonthly: "2100.00",
    ssStartAge: 67,
    raiseRate: "0.000000",
    ruleOf55: true,
  },
  {
    id: 903,
    personId: 91,
    retirementAge: 65,
    endAge: 90,
    socialSecurityMonthly: "1500.00",
    ssStartAge: 70,
    raiseRate: "0.040000",
    ruleOf55: true,
  },
];

/** The settings rows the profile takes. */
export const ADOPTED = [901, 902];

/** A per-person row, its decimals read as numbers (each dialect stores
 *  them its own way). */
export type PersonRow = {
  personId: number;
  retirementAge: number;
  endAge: number;
  socialSecurityMonthly: number;
  ssStartAge: number;
  raiseRate: number;
  ruleOf55: boolean | null;
};

/** The profiles by name, whether the active-profile setting names the
 *  first one, the settings rows each in it or not, and its per-person
 *  rows by person. */
export type Adoption = {
  profiles: string[];
  activeIsFirst: boolean;
  settings: { id: number; inProfile: boolean }[];
  personRows: PersonRow[];
};

/** Each person's per-person row comes from their own settings row the
 *  profile takes, else from the household row as the engine read it: the
 *  primary's (90 has none), else the lowest person id's (901), never the
 *  other marked primary's (902). */
const SOURCE_ROW: Record<number, number> = {
  90: 901,
  91: 901,
  92: 902,
  93: 901,
};

/** The adoption every path makes. */
export const ADOPTION: Adoption = {
  profiles: [PROFILE_NAME],
  activeIsFirst: true,
  settings: SETTINGS.map((s) => ({
    id: s.id,
    inProfile: ADOPTED.includes(s.id),
  })),
  personRows: PEOPLE.map((p) => {
    const s = SETTINGS.find((r) => r.id === SOURCE_ROW[p.id])!;
    return {
      personId: p.id,
      retirementAge: s.retirementAge,
      endAge: s.endAge,
      socialSecurityMonthly: Number(s.socialSecurityMonthly),
      ssStartAge: s.ssStartAge,
      raiseRate: Number(s.raiseRate),
      ruleOf55: s.ruleOf55,
    };
  }),
};

/** An install that already has a profile: its unassigned settings rows
 *  stay outside it, and nothing is written. */
export const HELD_PROFILE = { id: 95, name: "Invented Held Profile" };
