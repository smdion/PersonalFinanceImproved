import { planRetirementYear } from "@/lib/pure/household/household-timeline";
import { projectionJobs } from "@/lib/pure/household/profiles";
import { pickProfileSettingsRow } from "@/lib/pure/household/retirement-profile";
import { getPrimaryPerson } from "@/lib/pure/household/primary-person";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { resolveRetirementProfileId } from "@/server/data/retirement-profiles";
import { settingsFor } from "@/server/services/projection/engine-payload/settings-for";

/** Each person's birth year and planned retirement age under the active
 *  retirement profile, as the engine reads it (settingsFor); people without
 *  one are left out. Another profile's rows are another world's plan. */
async function plannedRetirements(db: Db) {
  const [profileId, people, personRows, settings] = await Promise.all([
    resolveRetirementProfileId(db),
    db.select().from(schema.people),
    db.select().from(schema.retirementProfilePeople),
    db.select().from(schema.retirementSettings),
  ]);
  const profilePeople = personRows.filter((r) => r.profileId === profileId);
  const primaryId = getPrimaryPerson(people)?.id ?? null;
  const household = pickProfileSettingsRow(settings, profileId, primaryId);
  return people.flatMap((p) => {
    const born = Number(String(p.dateOfBirth).slice(0, 4));
    const age = household
      ? settingsFor(p.id, { profilePeople, settings: household }).retirementAge
      : profilePeople.find((r) => r.personId === p.id)?.retirementAge;
    return born > 1900 && age != null
      ? [{ personId: p.id, birthYear: born, retirementAge: age }]
      : [];
  });
}

/**
 * The first year of withdrawals under the active retirement profile, as the
 * engine counts it (planRetirementYear). Null when nobody has a planned age.
 */
export async function householdRetirementYear(db: Db, asOf: Date) {
  const [planned, jobs] = await Promise.all([
    plannedRetirements(db),
    db.select().from(schema.jobs),
  ]);
  if (planned.length === 0) return null;
  return planRetirementYear(
    planned,
    projectionJobs(jobs, asOf).map((j) => j.personId),
  );
}
