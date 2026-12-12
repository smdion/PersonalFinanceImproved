import {
  deleteProfile,
  duplicateProfile,
} from "@/server/services/profiles/profile-lifecycle";
import { asc } from "drizzle-orm";
import { updateRetirementProfile } from "@/server/services/profiles/update-retirement-profile";
import { z } from "zod/v4";
import { zId, zInt4 } from "@/lib/utils/zod-fields";
import {
  createTRPCRouter,
  protectedProcedure,
  adminProcedure,
} from "../../trpc";
import * as schema from "@/lib/db/schema";

export const profileProcedures = {
  // retirement_scenarios has no write procedures: nothing in the app edits
  // it, so it can't change a projection unseen. Its selected row is read by
  // build-engine-payload and the relocation analysis.

  /**
   * Retirement Profiles CRUD; each profile is a complete, independent world. New profiles
   * come only from `duplicate`: retirement_settings has many NOT NULL columns with no
   * sensible blank default. adminProcedure throughout, like retirementSettings.upsert.
   */
  retirementProfiles: createTRPCRouter({
    /** Every Retirement profile, by id. */
    list: protectedProcedure.query(({ ctx }) =>
      ctx.db
        .select()
        .from(schema.retirementProfiles)
        .orderBy(asc(schema.retirementProfiles.id)),
    ),

    /** Duplicate a profile's per-person rows into a new profile (profile-lifecycle.ts). */
    duplicate: adminProcedure
      .input(
        z.object({
          sourceProfileId: zId,
          name: z.string().min(1).max(100),
          description: z.string().max(500).optional(),
        }),
      )
      .mutation(({ ctx, input }) =>
        duplicateProfile(ctx.db, "retirement", input),
      ),

    /** Rename / re-describe a profile, set its tax-law year, or set its Retirement budget
     *  (other assumptions: retirementSettings.upsert). `taxParamsYear` null tracks the latest tax
     *  data. A null budget part reads today's Budget's; a new Budget Profile clears the column. */
    update: adminProcedure
      .input(
        z.object({
          id: zId,
          name: z.string().min(1).max(100).optional(),
          description: z.string().max(500).nullish(),
          taxParamsYear: z.number().int().min(2000).max(2100).nullish(),
          retirementBudgetProfileId: zId.nullish(),
          retirementBudgetColumn: zInt4.min(0).nullish(),
          retirementBudgetAmount: z.number().min(0).lt(1e12).nullish(),
        }),
      )
      .mutation(({ ctx, input }) => updateRetirementProfile(ctx.db, input)),

    /** Refused for the last profile, the active one, or one a Plan holds. */
    delete: adminProcedure
      .input(z.object({ id: zId }))
      .mutation(({ ctx, input }) =>
        deleteProfile(ctx.db, "retirement", input.id),
      ),
  }),
};
