/** The write of one person's `retirement_profile_people` row: the per-person values
 *  (retirement age, end age, Social Security, Rule of 55, raise rate) the engine reads. */
import { eq, and } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import type { DbOrTx } from "@/lib/db";
import * as schema from "@/lib/db/schema";
import { zDecimal } from "@/lib/utils/zod-fields";
import { firstRow } from "@/lib/utils/first-row";
import { personForSave } from "@/server/services/household/person-for-save";

export const retirementProfilePersonInput = z.object({
  profileId: z.number().int(),
  personId: z.number().int(),
  retirementAge: z.number().int().min(18).max(100).optional(),
  endAge: z.number().int().min(30).max(120).optional(),
  socialSecurityMonthly: zDecimal.nullable().optional(),
  // PIA (monthly benefit at Full Retirement Age), per person and
  // opt-in; independent of socialSecurityMonthly. null means "not
  // opted in", never a household-wide default.
  socialSecurityPia: zDecimal.nullable().optional(),
  ssStartAge: z.number().int().min(62).max(70).nullable().optional(),
  ruleOf55Override: z.boolean().nullable().optional(),
});

type SettingsRow = typeof schema.retirementSettings.$inferSelect;

/** The values a settings row gives its person's `retirement_profile_people` row. */
export function profilePersonValues(row: SettingsRow) {
  return {
    retirementAge: row.retirementAge,
    endAge: row.endAge,
    socialSecurityMonthly: row.socialSecurityMonthly,
    ssStartAge: row.ssStartAge,
  };
}

/** After a settings save in a profile: a missing per-person row is made from the saved row; one
 *  that exists takes the sent Social Security and raise rate, a changed retirement age (the UI
 *  sends the stored ages back), and a changed end age, household-wide. */
export async function syncProfilePerson(
  tx: DbOrTx,
  profileId: number | null,
  saved: SettingsRow,
  before: SettingsRow | undefined,
  sent: {
    socialSecurityMonthly?: string;
    ssStartAge?: number;
    salaryAnnualIncrease?: string | null;
  },
) {
  if (profileId == null) return;
  const [own] = await tx
    .select()
    .from(schema.retirementProfilePeople)
    .where(
      and(
        eq(schema.retirementProfilePeople.profileId, profileId),
        eq(schema.retirementProfilePeople.personId, saved.personId),
      ),
    );
  const values = {
    ...profilePersonValues(saved),
    ...(sent.salaryAnnualIncrease != null && {
      salaryAnnualIncrease: sent.salaryAnnualIncrease,
    }),
  };
  const takes = (key: "socialSecurityMonthly" | "ssStartAge") =>
    sent[key] !== undefined || (before !== undefined && own?.[key] == null);
  const changed = own
    ? {
        ...(before?.retirementAge !== saved.retirementAge && {
          retirementAge: values.retirementAge,
        }),
        ...(takes("socialSecurityMonthly") && {
          socialSecurityMonthly: values.socialSecurityMonthly,
        }),
        ...(takes("ssStartAge") && { ssStartAge: values.ssStartAge }),
        ...(sent.salaryAnnualIncrease != null && {
          salaryAnnualIncrease: sent.salaryAnnualIncrease,
        }),
      }
    : values;
  const personId = saved.personId;
  if (Object.keys(changed).length > 0)
    await upsertRetirementProfilePerson({
      ctx: { db: tx },
      input: { profileId, personId, ...changed },
    });
  if (before?.endAge !== saved.endAge)
    await upsertRetirementProfileHouseholdFields({
      ctx: { db: tx },
      input: { profileId, endAge: saved.endAge },
    });
}

/** A user's save of one (profile, person) row: refused for a person not
 *  among the people, unless the profile already holds their row. */
export async function saveRetirementProfilePerson(
  save: Parameters<typeof upsertRetirementProfilePerson>[0],
) {
  const { profileId, personId } = save.input;
  const [held] = await save.ctx.db
    .select({ personId: schema.retirementProfilePeople.personId })
    .from(schema.retirementProfilePeople)
    .where(
      and(
        eq(schema.retirementProfilePeople.profileId, profileId),
        eq(schema.retirementProfilePeople.personId, personId),
      ),
    );
  const person = { sent: personId, stored: held?.personId };
  await personForSave(save.ctx.db, person, "this Retirement profile's row");
  return upsertRetirementProfilePerson(save);
}

/** Create or update one (profile, person) row; a field not sent keeps its stored value. */
async function upsertRetirementProfilePerson({
  ctx,
  input,
}: {
  ctx: { db: DbOrTx };
  // The raise rate: only a settings save's (syncProfilePerson), never the API's.
  input: z.output<typeof retirementProfilePersonInput> & {
    salaryAnnualIncrease?: string;
  };
}) {
  const [existing] = await ctx.db
    .select()
    .from(schema.retirementProfilePeople)
    .where(
      and(
        eq(schema.retirementProfilePeople.profileId, input.profileId),
        eq(schema.retirementProfilePeople.personId, input.personId),
      ),
    );
  // retirementAge/endAge are NOT NULL: the completeness invariant guarantees
  // `existing` in real flows, but a cold insert still needs concrete values.
  if (!existing && (input.retirementAge == null || input.endAge == null)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message:
        "Retirement age and end age are required to add a person to a new profile.",
    });
  }
  const { profileId, personId, ...patch } = input;
  const values = {
    profileId,
    personId,
    retirementAge: patch.retirementAge ?? existing!.retirementAge,
    endAge: patch.endAge ?? existing!.endAge,
    ...("socialSecurityMonthly" in patch
      ? { socialSecurityMonthly: patch.socialSecurityMonthly }
      : {}),
    ...("socialSecurityPia" in patch
      ? { socialSecurityPia: patch.socialSecurityPia }
      : {}),
    ...("ssStartAge" in patch ? { ssStartAge: patch.ssStartAge } : {}),
    ...("ruleOf55Override" in patch
      ? { ruleOf55Override: patch.ruleOf55Override }
      : {}),
    ...(patch.salaryAnnualIncrease !== undefined
      ? { salaryAnnualIncrease: patch.salaryAnnualIncrease }
      : {}),
  };
  return existing
    ? ctx.db
        .update(schema.retirementProfilePeople)
        .set(values)
        .where(eq(schema.retirementProfilePeople.id, existing.id))
        .returning()
        .then(firstRow)
    : ctx.db
        .insert(schema.retirementProfilePeople)
        .values(values)
        .returning()
        .then(firstRow);
}

export const retirementProfileHouseholdInput = z.object({
  profileId: z.number().int(),
  endAge: z.number().int().min(30).max(120).optional(),
  ssStartAge: z.number().int().min(62).max(70).nullable().optional(),
});

/** Write a household-wide field stored per person (end age, SS start age) to every person's
 *  row in the profile. */
export async function upsertRetirementProfileHouseholdFields({
  ctx,
  input,
}: {
  ctx: { db: DbOrTx };
  input: z.output<typeof retirementProfileHouseholdInput>;
}) {
  const { profileId, ...fields } = input;
  const patch = Object.fromEntries(
    Object.entries(fields).filter(([, v]) => v !== undefined), // superjson keeps a key sent as undefined
  );
  if (Object.keys(patch).length === 0) return [];
  return ctx.db
    .update(schema.retirementProfilePeople)
    .set(patch)
    .where(eq(schema.retirementProfilePeople.profileId, profileId))
    .returning();
}
