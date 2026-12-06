import { isNull, asc } from "drizzle-orm";
import { addPersonToRetirementProfile } from "@/server/services/profiles/duplicate-retirement-profile";
import * as schema from "@/lib/db/schema";
import { SK_ACTIVE_RETIREMENT_PROFILE_ID } from "@/lib/constants/settings-keys";
import { lockForTransaction } from "@/server/data/lock-row";
import { getPrimaryPerson } from "@/lib/pure/household/primary-person";
import type { DbOrTx, Db } from "@/lib/db";
import { upsertSetting } from "@/server/data/settings";
import { profilePersonValues } from "@/server/services/profiles/retirement-profile-people";

/** The name of an install's first Retirement profile. */
export const FIRST_RETIREMENT_PROFILE_NAME = "Current Retirement";

/** Held by whatever may create the first profile, inside its transaction. */
export function lockFirstRetirementProfile(tx: DbOrTx): Promise<void> {
  return lockForTransaction(tx, "first-retirement-profile");
}

/**
 * Give an install with saved settings but no Retirement profile its first one, "Current
 * Retirement" (active), adopting its settings rows with `raiseRates` and every person.
 * No-op once a profile exists or before any settings are saved; returns the new id or null.
 */
export async function adoptFirstRetirementProfile(
  db: DbOrTx,
  raiseRates?: ReadonlyMap<number, string | null | undefined>,
): Promise<number | null> {
  return (db as Db).transaction(async (tx) => {
    // Two saves at once: the second waits here, then finds the profile.
    await lockFirstRetirementProfile(tx);
    const [anyProfile] = await tx
      .select({ id: schema.retirementProfiles.id })
      .from(schema.retirementProfiles)
      .limit(1);
    if (anyProfile) return null;
    const settings = await tx
      .select()
      .from(schema.retirementSettings)
      .where(isNull(schema.retirementSettings.profileId))
      .orderBy(asc(schema.retirementSettings.personId));
    if (settings.length === 0) return null;

    const people = await tx
      .select()
      .from(schema.people)
      .orderBy(asc(schema.people.id));
    const primary = getPrimaryPerson(people);
    const byPerson = new Map(settings.map((s) => [s.personId, s]));

    const [profile] = await tx
      .insert(schema.retirementProfiles)
      .values({ name: FIRST_RETIREMENT_PROFILE_NAME })
      .returning({ id: schema.retirementProfiles.id });
    const profileId = profile!.id;
    await tx
      .update(schema.retirementSettings)
      .set({ profileId })
      .where(isNull(schema.retirementSettings.profileId));
    await tx.insert(schema.retirementProfilePeople).values(
      settings.map((src) => ({
        profileId,
        personId: src.personId,
        ...profilePersonValues(src),
        salaryAnnualIncrease: raiseRates?.get(src.personId),
      })),
    );
    for (const p of people)
      if (!byPerson.has(p.id))
        await addPersonToRetirementProfile(
          tx,
          { profileId, sourceProfileId: profileId },
          p.id,
          primary?.id,
        );
    await upsertSetting(tx, SK_ACTIVE_RETIREMENT_PROFILE_ID, profileId);
    return profileId;
  });
}
