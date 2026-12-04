/** The active retirement profile's household settings row. */

import { and, asc, eq } from "drizzle-orm";
import { finiteNumberOrNull } from "@/lib/utils/numbers";
import { missingRaiseRateNote } from "@/lib/config/display-labels";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import {
  pickProfileSettingsRow,
  resolveRetirementProfileIdFrom,
} from "@/lib/pure/household/retirement-profile";

/**
 * The settings row of the active retirement profile (unset or stale = the
 * lowest id), the primary person's within it (pickProfileSettingsRow).
 */
export async function loadActiveRetirementSettings(
  db: Db,
  appSettings: { key: string; value: unknown }[],
  primaryPersonId: number | null,
) {
  const [retSettings, retProfiles] = await Promise.all([
    db.select().from(schema.retirementSettings),
    db
      .select()
      .from(schema.retirementProfiles)
      .orderBy(asc(schema.retirementProfiles.id)),
  ]);
  return pickProfileSettingsRow(
    retSettings,
    resolveRetirementProfileIdFrom(appSettings, retProfiles),
    primaryPersonId,
  );
}

/** A person's raise rate in a settings row's profile, from their per-person
 *  row (its only copy). None stored grows by none, with the projection's note
 *  naming them. */
export async function loadRaiseRate(
  db: Db,
  { profileId }: { profileId: number | null },
  { id: personId, name }: { id: number; name: string },
): Promise<{ rate: number; note?: string }> {
  const [row] =
    profileId == null
      ? []
      : await db
          .select({
            rate: schema.retirementProfilePeople.salaryAnnualIncrease,
          })
          .from(schema.retirementProfilePeople)
          .where(
            and(
              eq(schema.retirementProfilePeople.profileId, profileId),
              eq(schema.retirementProfilePeople.personId, personId),
            ),
          );
  const rate = finiteNumberOrNull(row?.rate);
  return rate == null
    ? { rate: 0, note: missingRaiseRateNote(name) }
    : { rate };
}
