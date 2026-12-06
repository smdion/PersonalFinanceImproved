import { eq, asc, and } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod/v4";
import { zId } from "@/lib/utils/zod-fields";
import {
  createTRPCRouter,
  protectedProcedure,
  adminProcedure,
} from "../../trpc";
import * as schema from "@/lib/db/schema";
import { fitsColumnsOf, zDecimalFor } from "@/lib/db/column-bounds";
import {
  retirementSettingsInput,
  upsertRetirementSettings,
} from "@/server/services/profiles/retirement-settings";

const settingsBounds = fitsColumnsOf(schema.retirementSettings);

export const settingsProcedures = {
  retirementSettings: createTRPCRouter({
    /**
     * Every retirement settings row (one per profile and person), by person.
     */
    list: protectedProcedure.query(({ ctx }) =>
      ctx.db
        .select()
        .from(schema.retirementSettings)
        .orderBy(asc(schema.retirementSettings.personId)),
    ),
    // Every read and write is scoped by profile (one row per profile and person).
    // `profileId` omitted resolves to the globally-active profile; `null` scopes to the
    // null-profile rows via `isNull`. Never collapse the two with `??`.
    upsert: adminProcedure
      .input(retirementSettingsInput.superRefine(settingsBounds))
      .mutation(({ ctx, input }) => upsertRetirementSettings(ctx, input)),

    // Writes only one (profile, person)'s per-person raise rate; never fan it out.
    // UPDATE-only: the completeness invariant guarantees the row, so a missing
    // one is an error, not a guessed insert.
    upsertPersonRaiseRate: adminProcedure
      .input(
        z
          .object({
            profileId: zId,
            personId: zId,
            salaryAnnualIncrease: zDecimalFor(
              schema.retirementProfilePeople.salaryAnnualIncrease,
            ),
          })
          .superRefine(settingsBounds),
      )
      .mutation(async ({ ctx, input }) => {
        const [row] = await ctx.db
          .update(schema.retirementProfilePeople)
          .set({ salaryAnnualIncrease: input.salaryAnnualIncrease })
          .where(
            and(
              eq(schema.retirementProfilePeople.profileId, input.profileId),
              eq(schema.retirementProfilePeople.personId, input.personId),
            ),
          )
          .returning();
        if (!row) {
          // .mutation() — friendlyMutationError only passes a message
          // through for BAD_REQUEST (NOT_FOUND gets fixed generic copy).
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "No retirement settings for this person yet — open the Retirement page first.",
          });
        }
        return row;
      }),
  }),
};
