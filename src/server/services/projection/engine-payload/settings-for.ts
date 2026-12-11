/**
 * One person's retirement settings in the active profile: their own
 * per-person row, the profile's household values where a field is empty.
 */
import { finiteNumberOrNull } from "@/lib/utils/numbers";
import { missingRaiseRateNote } from "@/lib/config/display-labels";
import type * as schema from "@/lib/db/schema";
import { calendarMonth, calendarYear } from "@/lib/utils/date";
import type { RetirementData } from "./load";

type SettingsRow = typeof schema.retirementSettings.$inferSelect;
type ProfilePersonRow = typeof schema.retirementProfilePeople.$inferSelect;

/** The active profile's rows, and what a person with no row reads. */
export type ActiveProfileRows = {
  /** The active profile's `retirement_profile_people` rows. */
  profilePeople: ProfilePersonRow[];
  /** The active profile's household row (pickProfileSettingsRow). */
  settings: SettingsRow;
};

/**
 * A person's settings, each looked up once: their per-person row's field, or
 * the profile's household value where it is null or they have no row (every
 * person in a profile has one). The raise rate and Rule of 55 have none.
 */
export function settingsFor(personId: number, profile: ActiveProfileRows) {
  const { settings } = profile;
  const pp = profile.profilePeople.find((r) => r.personId === personId);
  return {
    retirementAge: pp?.retirementAge ?? settings.retirementAge,
    endAge: pp?.endAge ?? settings.endAge,
    // Only the per-person row holds it: null or no number is missing (warned),
    // never another person's. An explicit 0 is a real rate (a cap, a freeze).
    salaryAnnualIncrease: finiteNumberOrNull(pp?.salaryAnnualIncrease),
    socialSecurityMonthly:
      pp?.socialSecurityMonthly ?? settings.socialSecurityMonthly,
    // PIA is per person with no household value. null is "not opted in".
    socialSecurityPia: pp?.socialSecurityPia ?? null,
    ssStartAge: pp?.ssStartAge ?? settings.ssStartAge,
    // Only the per-person row holds it; null there is "not overridden".
    ruleOf55Override: pp?.ruleOf55Override ?? true,
  };
}

/** The household person's settings: the household row's person, read from
 *  their per-person row like anyone else's. */
export const householdPersonValues = (profile: ActiveProfileRows) =>
  settingsFor(profile.settings.personId, profile);

/** A person's raise rate as a growth rate (settingsFor's): none stored grows by
 *  none, with the projection's note naming them. */
export function raiseRateFor(
  { id, name }: { id: number; name: string },
  profile: ActiveProfileRows,
): { rate: number; note?: string } {
  const rate = settingsFor(id, profile).salaryAnnualIncrease;
  return rate == null
    ? { rate: 0, note: missingRaiseRateNote(name) }
    : { rate };
}

/**
 * Each person's retirement settings in the active profile (per-person
 * age display and editing), with the what-if retirement age applied. A
 * person with no raise rate stored grows by none and is named.
 */
export function perPersonSettingsFor(
  people: RetirementData["people"],
  activeProfileRows: ActiveProfileRows,
  opts: { retirementAgeDelta?: number },
) {
  const missingRaiseRate: string[] = [];
  const perPersonSettings = people.map((p) => {
    const own = settingsFor(p.id, activeProfileRows);
    if (own.salaryAnnualIncrease == null) missingRaiseRate.push(p.name);
    return {
      personId: p.id,
      name: p.name,
      birthYear: calendarYear(p.dateOfBirth),
      dateOfBirth: p.dateOfBirth,
      retirementAge: own.retirementAge + (opts.retirementAgeDelta ?? 0),
      endAge: own.endAge,
      // The effective raise rate: the per-person control edits it directly.
      // Null = none stored (warned): a save never turns it into 0.
      salaryAnnualIncrease:
        own.salaryAnnualIncrease == null
          ? null
          : String(own.salaryAnnualIncrease),
      socialSecurityMonthly: own.socialSecurityMonthly,
      socialSecurityPia: own.socialSecurityPia,
      ssStartAge: own.ssStartAge,
      ruleOf55Override: own.ruleOf55Override,
      // The stored spouse, only when one is stored (spousePair falls back without it).
      ...(p.spousePersonId != null ? { spousePersonId: p.spousePersonId } : {}),
    };
  });

  // The engine's list of the household's people, one person included.
  const enginePeople = people.map((p) => ({
    personId: p.id,
    birthYear: calendarYear(p.dateOfBirth),
    birthMonth: calendarMonth(p.dateOfBirth),
    medicarePartD: p.medicarePartD,
  }));
  const householdPerson = householdPersonValues(activeProfileRows);
  return { perPersonSettings, enginePeople, missingRaiseRate, householdPerson };
}
