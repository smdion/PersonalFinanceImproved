// Copies a Retirement Profile with each person's rows (profile-lifecycle's
// duplicateProfile for the retirement kind).
import { asc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { copiedSettingsRow } from "@/server/services/profiles/retirement-settings-row";
import { getPrimaryPerson } from "@/lib/pure/household/primary-person";

export type RetirementProfile = typeof schema.retirementProfiles.$inferSelect;
export type DuplicateInput = { sourceProfileId: number; name: string };

/** Each person's own source rows into the new profile; the primary
 *  person's row for anyone with none of their own. */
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
    const primaryPerson = getPrimaryPerson(people);

    const sourceSettings = await tx
      .select()
      .from(schema.retirementSettings)
      .where(eq(schema.retirementSettings.profileId, input.sourceProfileId));
    const sourceHousehold =
      (primaryPerson
        ? sourceSettings.find((s) => s.personId === primaryPerson.id)
        : undefined) ?? sourceSettings[0];
    if (!sourceHousehold) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Source profile has no settings to clone.",
      });
    }

    const sourcePeopleRows = await tx
      .select()
      .from(schema.retirementProfilePeople)
      .where(
        eq(schema.retirementProfilePeople.profileId, input.sourceProfileId),
      );
    const sourcePrimaryPeopleRow =
      (primaryPerson
        ? sourcePeopleRows.find((r) => r.personId === primaryPerson.id)
        : undefined) ?? sourcePeopleRows[0];

    const [newProfile] = await tx
      .insert(schema.retirementProfiles)
      .values({
        name: input.name,
        description: input.description ?? null,
      })
      .returning();
    if (!newProfile) throw new Error("Failed to create profile.");

    const sourceSettingsByPerson = new Map(
      sourceSettings.map((s) => [s.personId, s]),
    );
    await tx.insert(schema.retirementSettings).values(
      people.map((p) => {
        const src = sourceSettingsByPerson.get(p.id) ?? sourceHousehold;
        const {
          id: _hhId,
          personId: _hhPersonId,
          profileId: _hhProfileId,
          ...fields
        } = src;
        return copiedSettingsRow({
          ...fields,
          personId: p.id,
          profileId: newProfile.id,
        });
      }),
    );

    if (sourcePrimaryPeopleRow) {
      const sourcePeopleByPerson = new Map(
        sourcePeopleRows.map((r) => [r.personId, r]),
      );
      await tx.insert(schema.retirementProfilePeople).values(
        people.map((p) => {
          const own = sourcePeopleByPerson.get(p.id);
          const {
            id: _ppId,
            personId: _ppPersonId,
            profileId: _ppProfileId,
            ...fields
          } = own ?? sourcePrimaryPeopleRow;
          // A person with no row of their own takes no one's raise rate (unset, warned).
          return {
            ...fields,
            salaryAnnualIncrease: own?.salaryAnnualIncrease ?? null,
            personId: p.id,
            profileId: newProfile.id,
          };
        }),
      );
    }

    return newProfile;
  });
}
