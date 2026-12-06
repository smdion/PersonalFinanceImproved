import { eq } from "drizzle-orm";
import { log } from "@/lib/logger";
import { z } from "zod/v4";
import { zId, zInt4 } from "@/lib/utils/zod-fields";
import { TRPCError } from "@trpc/server";
import { budgetProcedure } from "../../trpc";
import * as schema from "@/lib/db/schema";
import { canRemoveColumn } from "@/lib/pure/household/profiles";
import { storedAmountList } from "@/lib/pure/budget/item-amount";
import {
  columnLabelsSchema,
  columnMonthsSchema,
} from "@/lib/db/shapes/json-schemas";
import { requireLockedBudgetProfile } from "@/server/services/budget/budget-client";
import { shiftStoredColumnSettings } from "@/server/data/column-settings";
import type { Db, DbOrTx } from "@/lib/db";

type BudgetProfileRow = typeof schema.budgetProfiles.$inferSelect;

/** Runs a column edit in one transaction on the target profile (active if
 *  not given), read under its row lock, so column edits merge one at a time. */
async function editLockedProfile(
  db: Db,
  profileId: number | undefined,
  edit: (tx: DbOrTx, profile: BudgetProfileRow) => Promise<void>,
): Promise<{ ok: true }> {
  await db.transaction(async (tx) =>
    edit(tx, await requireLockedBudgetProfile(tx, profileId)),
  );
  return { ok: true };
}

/** Each of the profile's items' amounts as `change` makes them from the
 *  stored ones (text kept as stored); amounts that aren't a list: skipped. */
async function rewriteItemAmounts(
  tx: DbOrTx,
  profileId: number,
  change: (amounts: number[]) => number[],
): Promise<void> {
  const items = await tx
    .select()
    .from(schema.budgetItems)
    .where(eq(schema.budgetItems.profileId, profileId));
  for (const item of items) {
    const stored = storedAmountList(item.amounts);
    if (stored === null) continue;
    await tx
      .update(schema.budgetItems)
      .set({ amounts: change(stored) })
      .where(eq(schema.budgetItems.id, item.id));
  }
}

export const columnProcedures = {
  /** Add a new column (budget mode) to the target profile (active if not given). */
  addColumn: budgetProcedure
    .input(z.object({ label: z.string().min(1), profileId: zId.optional() }))
    .mutation(({ ctx, input }) =>
      // Atomic: the new column must land on the profile AND on every item's
      // amounts array together, or the budget is left ragged.
      editLockedProfile(ctx.db, input.profileId, async (tx, profile) => {
        const newLabels = columnLabelsSchema.parse([
          ...profile.columnLabels,
          input.label,
        ]);
        const newMonths = profile.columnMonths
          ? columnMonthsSchema.parse([...(profile.columnMonths as number[]), 0])
          : null;
        await tx
          .update(schema.budgetProfiles)
          .set({
            columnLabels: newLabels,
            columnMonths: newMonths,
          })
          .where(eq(schema.budgetProfiles.id, profile.id));

        // A 0 in the new column of each item's amounts, by column index: a
        // list short of the profile's columns keeps its missing ones missing
        // (stored null, read as $0 with a note), never a made-up 0.
        const newCol = profile.columnLabels.length;
        await rewriteItemAmounts(tx, profile.id, (amounts) => {
          amounts.length = Math.max(amounts.length, newCol);
          amounts.splice(newCol, 0, 0);
          return amounts;
        });
      }),
    ),

  /** Remove a column (budget mode) from the target profile (active if not given). */
  removeColumn: budgetProcedure
    .input(
      z.object({
        colIndex: zInt4.min(0),
        profileId: zId.optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      // Atomic: drop the column from the profile, from every item's amounts
      // array and from the stored column settings that name it (see addColumn).
      editLockedProfile(ctx.db, input.profileId, async (tx, profile) => {
        const colCheck = canRemoveColumn(
          profile.columnLabels.length,
          input.colIndex,
        );
        if (!colCheck.allowed)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: colCheck.reason,
          });
        const newLabels = columnLabelsSchema.parse(
          profile.columnLabels.filter(
            (_: string, i: number) => i !== input.colIndex,
          ),
        );
        const newMonths = profile.columnMonths
          ? columnMonthsSchema.parse(
              (profile.columnMonths as number[]).filter(
                (_: number, i: number) => i !== input.colIndex,
              ),
            )
          : null;
        await tx
          .update(schema.budgetProfiles)
          .set({
            columnLabels: newLabels,
            columnMonths: newMonths,
          })
          .where(eq(schema.budgetProfiles.id, profile.id));

        // Remove the column from each item's amounts, by column index (a list
        // that stops short of it stays as stored)
        await rewriteItemAmounts(tx, profile.id, (amounts) =>
          amounts.filter((_, i) => i !== input.colIndex),
        );
        await shiftStoredColumnSettings(
          tx,
          profile.id,
          input.colIndex,
          newLabels.length,
        );
      }),
    ),

  /** Rename a column (budget mode). */
  renameColumn: budgetProcedure
    .input(
      z.object({
        colIndex: zInt4.min(0),
        label: z.string().trim().min(1),
        profileId: zId.optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      editLockedProfile(ctx.db, input.profileId, async (tx, profile) => {
        if (input.colIndex >= profile.columnLabels.length)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Invalid column index",
          });
        const newLabels = [...profile.columnLabels];
        newLabels[input.colIndex] = input.label;
        await tx
          .update(schema.budgetProfiles)
          .set({ columnLabels: columnLabelsSchema.parse(newLabels) })
          .where(eq(schema.budgetProfiles.id, profile.id));
      }),
    ),

  /** Update column months for weighted budget profiles. */
  updateColumnMonths: budgetProcedure
    .input(
      z.object({
        columnMonths: columnMonthsSchema,
        profileId: zId.optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      editLockedProfile(ctx.db, input.profileId, async (tx, profile) => {
        if (input.columnMonths) {
          if (input.columnMonths.length !== profile.columnLabels.length) {
            log("warn", "budget_column_mismatch", {
              field: "columnMonths",
              expected: profile.columnLabels.length,
              got: input.columnMonths.length,
            });
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: "This budget's columns changed — reload and try again.",
            });
          }
          const sum = input.columnMonths.reduce((s, m) => s + m, 0);
          if (sum !== 12) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `Column months must sum to 12 (got ${sum}) — the weighted annual total assumes a full year.`,
            });
          }
        }
        await tx
          .update(schema.budgetProfiles)
          .set({ columnMonths: input.columnMonths })
          .where(eq(schema.budgetProfiles.id, profile.id));
      }),
    ),
};
