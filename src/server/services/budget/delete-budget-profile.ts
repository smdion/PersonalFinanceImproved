/** Deleting a Budget Profile, with every pick of it and the column that pick indexes. */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { canDeleteBudgetProfile } from "@/lib/pure/household/profiles";
import { getActiveBudgetProfile } from "@/server/data/budget-profiles";
import { assertNoPlanUses } from "@/server/services/profiles/plans";

/** Refuses a missing, active or Plan-used profile, in the delete's transaction.
 *  A column indexes its own profile, so each pick loses its column too: the
 *  Retirement budget reads today's Budget, and a budget-app link none chosen. */
export async function deleteBudgetProfile(db: Db, id: number) {
  await db.transaction(async (tx) => {
    const [profile] = await tx
      .select()
      .from(schema.budgetProfiles)
      .where(eq(schema.budgetProfiles.id, id));
    if (!profile)
      throw new TRPCError({ code: "NOT_FOUND", message: "Profile not found" });
    const active = await getActiveBudgetProfile(tx);
    const deleteCheck = canDeleteBudgetProfile({
      isActive: active?.id === profile.id,
    });
    if (!deleteCheck.allowed)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: deleteCheck.reason,
      });
    await assertNoPlanUses(tx, "budget", id);

    await tx
      .update(schema.retirementProfiles)
      .set({ retirementBudgetProfileId: null, retirementBudgetColumn: null })
      .where(eq(schema.retirementProfiles.retirementBudgetProfileId, id));
    await tx
      .update(schema.apiConnections)
      .set({ linkedProfileId: null, linkedColumnIndex: null })
      .where(eq(schema.apiConnections.linkedProfileId, id));
    await tx
      .delete(schema.budgetItems)
      .where(eq(schema.budgetItems.profileId, id));
    await tx
      .delete(schema.budgetProfiles)
      .where(eq(schema.budgetProfiles.id, id));
  });
}
