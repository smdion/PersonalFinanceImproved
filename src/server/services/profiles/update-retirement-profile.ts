/** A Retirement Profile's own fields: its name, tax-law year and Retirement budget. */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import * as schema from "@/lib/db/schema";
import type { Db } from "@/lib/db";
import { firstRow } from "@/lib/utils/first-row";

export type RetirementProfileUpdate = {
  id: number;
  name?: string;
  description?: string | null;
  taxParamsYear?: number | null;
  retirementBudgetProfileId?: number | null;
  retirementBudgetColumn?: number | null;
  /** Whole dollars and cents a year; null clears it. */
  retirementBudgetAmount?: number | null;
};

/** Writes the fields given; a Budget Profile id that names no profile is refused.
 *  A column indexes its own Budget Profile, so a profile given without one clears it. */
export async function updateRetirementProfile(
  db: Db,
  { id, retirementBudgetAmount, ...fields }: RetirementProfileUpdate,
) {
  const clearsColumn =
    fields.retirementBudgetProfileId !== undefined &&
    fields.retirementBudgetColumn === undefined;
  const budgetProfileId = fields.retirementBudgetProfileId;
  if (budgetProfileId != null) {
    const found = await db
      .select({ id: schema.budgetProfiles.id })
      .from(schema.budgetProfiles)
      .where(eq(schema.budgetProfiles.id, budgetProfileId));
    if (found.length === 0)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "That Budget Profile doesn't exist.",
      });
  }
  return db
    .update(schema.retirementProfiles)
    .set({
      ...fields,
      ...(clearsColumn && { retirementBudgetColumn: null }),
      ...(retirementBudgetAmount !== undefined && {
        retirementBudgetAmount:
          retirementBudgetAmount === null
            ? null
            : retirementBudgetAmount.toFixed(2),
      }),
    })
    .where(eq(schema.retirementProfiles.id, id))
    .returning()
    .then(firstRow);
}
