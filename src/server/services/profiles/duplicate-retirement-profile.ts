// Copies a Retirement Profile's per-person rows: one person's into a profile
// (addPersonToRetirementProfile), or every person's into a new profile
// (profile-lifecycle's duplicateProfile for the retirement kind).
import { asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { Db, DbOrTx } from "@/lib/db";
import { copiedSettingsRow } from "@/server/services/profiles/retirement-settings-row";
import { getPrimaryPerson } from "@/lib/pure/household/primary-person";
import { loadProfilePeople } from "@/server/data/retirement-settings";

export type RetirementProfile = typeof schema.retirementProfiles.$inferSelect;
export type DuplicateInput = { sourceProfileId: number; name: string };

/** Completeness invariant: give a person with no rows in `profileId` a row in each table, cloned
 *  from `sourceProfileId`'s: their own, else the primary person's (else the lowest id's) with the
 *  raise rate unset. Skips a table the source has no row in. */
export async function addPersonToRetirementProfile(
  tx: DbOrTx,
  target: { profileId: number; sourceProfileId: number },
  personId: number,
  primaryPersonId: number | undefined,
): Promise<void> {
  const { profileId, sourceProfileId } = target;
  const pick = <Row extends { personId: number }>(rows: Row[]) =>
    rows.find((r) => r.personId === personId) ??
    rows.find((r) => r.personId === primaryPersonId) ??
    rows[0];
  const settingsRows = await tx
    .select()
    .from(schema.retirementSettings)
    .where(eq(schema.retirementSettings.profileId, sourceProfileId))
    .orderBy(asc(schema.retirementSettings.personId));
  const sourceSettings = pick(settingsRows);
  if (sourceSettings) {
    const {
      id: _hhId,
      personId: _hhPersonId,
      profileId: _hhProfileId,
      ...householdFields
    } = sourceSettings;
    await tx
      .insert(schema.retirementSettings)
      .values(copiedSettingsRow({ ...householdFields, personId, profileId }));
  }

  const sourcePersonRow = pick(
    await loadProfilePeople(tx, { profileId: sourceProfileId }),
  );
  if (sourcePersonRow) {
    const {
      id: _ppId,
      personId: sourcePersonId,
      profileId: _ppProfileId,
      salaryAnnualIncrease,
      ...perPersonFields
    } = sourcePersonRow;
    // A raise rate is each person's own: a row cloned from someone else's has none.
    const ownRate = sourcePersonId === personId ? salaryAnnualIncrease : null;
    await tx.insert(schema.retirementProfilePeople).values({
      ...perPersonFields,
      salaryAnnualIncrease: ownRate,
      personId,
      profileId,
    });
  }
}

export function sourceNotFound(): TRPCError {
  return new TRPCError({
    code: "NOT_FOUND",
    message: "Source profile not found",
  });
}

/** Each person's rows into the new profile through addPersonToRetirementProfile. */
export function duplicateRetirementProfile(
  db: Db,
  input: DuplicateInput & { description?: string },
): Promise<RetirementProfile> {
  return db.transaction(async (tx) => {
    const people = await tx
      .select()
      .from(schema.people)
      .orderBy(asc(schema.people.id));
    if (people.length === 0) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "No people exist to seed the new profile with.",
      });
    }
    const [anySourceSettings] = await tx
      .select({ id: schema.retirementSettings.id })
      .from(schema.retirementSettings)
      .where(eq(schema.retirementSettings.profileId, input.sourceProfileId))
      .limit(1);
    if (!anySourceSettings) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Source profile has no settings to clone.",
      });
    }

    const [source] = await tx
      .select()
      .from(schema.retirementProfiles)
      .where(eq(schema.retirementProfiles.id, input.sourceProfileId));
    if (!source) throw sourceNotFound();
    // Every column of the source but its identity, name and description.
    const {
      id: _id,
      name: _name,
      description: _description,
      createdAt: _createdAt,
      ...copied
    } = source;
    const [newProfile] = await tx
      .insert(schema.retirementProfiles)
      .values({
        ...copied,
        name: input.name,
        description: input.description ?? null,
      })
      .returning();
    if (!newProfile) throw new Error("Failed to create profile.");

    const target = {
      profileId: newProfile.id,
      sourceProfileId: input.sourceProfileId,
    };
    const primaryPersonId = getPrimaryPerson(people)?.id;
    for (const p of people)
      await addPersonToRetirementProfile(tx, target, p.id, primaryPersonId);
    const changes = await tx
      .select()
      .from(schema.retirementBudgetChanges)
      .where(eq(schema.retirementBudgetChanges.profileId, source.id));
    if (changes.length > 0)
      await tx.insert(schema.retirementBudgetChanges).values(
        changes.map(({ id: _, ...c }) => ({
          ...c,
          profileId: newProfile.id,
        })),
      );
    return newProfile;
  });
}
