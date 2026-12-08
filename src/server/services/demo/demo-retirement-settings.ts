// The demo seed's retirement settings rows: the profile's household row and
// each other person's own, then the first Retirement profile.
import { eq } from "drizzle-orm";
import type { DemoProfile } from "@/lib/demo";
import * as schema from "@/lib/db/schema";
import type { DbOrTx } from "@/lib/db";
import {
  NEW_HOUSEHOLD_ROW,
  newRowAcaHouseholdSize,
} from "@/server/services/profiles/retirement-settings-row";
import type { RetirementSettingsInsert } from "@/server/services/profiles/retirement-settings-row";
import { adoptFirstRetirementProfile } from "@/server/services/profiles/first-retirement-profile";

/** A new household's rows (NEW_HOUSEHOLD_ROW), one per person the profile names,
 *  and the first Retirement profile holding them. */
export async function seedRetirementSettings(
  db: DbOrTx,
  profile: DemoProfile,
  people: readonly { id: number; name: string; isPrimaryUser: boolean }[],
  seededOn: Date,
) {
  const personIdByName = new Map(people.map((p) => [p.name, p.id]));
  const householdSize = await newRowAcaHouseholdSize(db, {
    rowStatus: NEW_HOUSEHOLD_ROW.filingStatus,
    people,
    appSettings: profile.appSettings,
    asOf: seededOn,
  });
  const rs = profile.retirementSettings;
  const personId = personIdByName.get(rs.personName)!;
  await db.insert(schema.retirementSettings).values({
    personId,
    retirementAge: rs.retirementAge,
    endAge: rs.endAge,
    returnAfterRetirement: rs.returnAfterRetirement,
    annualInflation: rs.annualInflation,
    withdrawalRate: rs.withdrawalRate,
    withdrawalStrategy: rs.withdrawalStrategy,
    socialSecurityMonthly: rs.socialSecurityMonthly,
    ssStartAge: rs.ssStartAge,
    ...NEW_HOUSEHOLD_ROW,
    householdSize,
  } satisfies RetirementSettingsInsert);
  if (profile.perPersonRetirementSettings) {
    for (const prs of profile.perPersonRetirementSettings) {
      const prsPersonId = personIdByName.get(prs.personName);
      if (prsPersonId && prsPersonId !== personId) {
        await db.insert(schema.retirementSettings).values({
          personId: prsPersonId,
          retirementAge: prs.retirementAge ?? rs.retirementAge,
          endAge: prs.endAge ?? rs.endAge,
          returnAfterRetirement: rs.returnAfterRetirement,
          annualInflation: rs.annualInflation,
          withdrawalRate: prs.withdrawalRate ?? rs.withdrawalRate,
          withdrawalStrategy: rs.withdrawalStrategy,
          socialSecurityMonthly: prs.socialSecurityMonthly,
          ssStartAge: prs.ssStartAge,
          ...NEW_HOUSEHOLD_ROW,
          householdSize,
        } satisfies RetirementSettingsInsert);
      }
    }
  }
  // The first Retirement profile, as a real install gets it; every person's
  // raise rate is the demo's one rate, on their per-person row.
  const profileId = await adoptFirstRetirementProfile(db);
  if (profileId == null) return;
  await db
    .update(schema.retirementProfilePeople)
    .set({ salaryAnnualIncrease: rs.salaryAnnualIncrease })
    .where(eq(schema.retirementProfilePeople.profileId, profileId));
}
