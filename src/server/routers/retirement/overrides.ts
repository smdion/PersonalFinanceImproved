import { eq, asc } from "drizzle-orm";
import { z } from "zod/v4";
import {
  createTRPCRouter,
  protectedProcedure,
  adminProcedure,
  brokerageProcedure,
  getSessionUserLabel,
} from "../../trpc";
import * as schema from "@/lib/db/schema";
import { fitsColumnsOf } from "@/lib/db/column-bounds";
import { zDecimal, zId, zYear } from "@/lib/utils/zod-fields";
import { firstRow } from "@/lib/utils/first-row";
import { accountCategoryEnum } from "@/lib/config/account-types";
import { decumulationOverrideArraySchema } from "@/lib/pure/engine/types";
import { accumulationOverrideArraySchema } from "@/server/services/projection/projection-run";
import { editableSavedSet } from "@/server/services/projection/saved-override-rows";
import {
  storedSet,
  storeSet,
} from "@/server/services/projection/saved-override-store";
import { personForSave } from "@/server/services/household/person-for-save";
import { personForUpdate } from "@/server/services/household/person-for-update";

const salaryBounds = fitsColumnsOf(schema.retirementSalaryOverrides);
const budgetBounds = fitsColumnsOf(schema.retirementBudgetChanges);
const savedSalary = "this salary change";

type NamedTarget = {
  targetAccountName?: string;
  targetPerformanceAccountId?: number | null;
};

/** A saved lump sum or event that names its account carries the id key
 *  (null: no single account matched): tag 0023's gate (`withTarget`) picks
 *  one for a keyless name on restore. A stored keyless one still reads. */
function refuseUnkeyedNames(
  entries: readonly NamedTarget[] | undefined,
  path: PropertyKey[],
  check: z.RefinementCtx,
) {
  entries?.forEach((entry, i) => {
    if (
      entry.targetAccountName &&
      entry.targetPerformanceAccountId === undefined
    )
      check.addIssue({
        code: "custom",
        path: [...path, i, "targetPerformanceAccountId"],
        message:
          "This lump sum names an account without its id, so it isn't saved. Choose its account again.",
      });
  });
}

const keyedLumpSums = (
  rows: readonly { lumpSums?: readonly NamedTarget[] }[],
  check: z.RefinementCtx,
) =>
  rows.forEach((row, i) =>
    refuseUnkeyedNames(row.lumpSums, [i, "lumpSums"], check),
  );

/** What each kind's save takes: the projection's override shapes and the
 *  Brokerage page's planned events (built on call: the account types are
 *  read at call time), each named target keyed. */
function savedSetShape(kind: "accumulation" | "decumulation" | "brokerage") {
  if (kind === "accumulation")
    return accumulationOverrideArraySchema.superRefine(keyedLumpSums);
  if (kind === "decumulation")
    return decumulationOverrideArraySchema.superRefine(keyedLumpSums);
  return z
    .array(
      z.object({
        id: z.string(),
        year: z.string(),
        amount: z.string(),
        targetAccount: z.enum(accountCategoryEnum()),
        targetAccountName: z.string(),
        targetOwnerName: z.string(),
        targetPerformanceAccountId: zId.nullable().optional(),
        targetOwnerPersonId: zId.nullable().optional(),
        taxType: z.enum(["traditional", "roth", ""]),
        label: z.string(),
      }),
    )
    .superRefine((events, check) => refuseUnkeyedNames(events, [], check));
}

const savedSetKindInput = z.object({
  overrideType: z.enum(["accumulation", "decumulation", "brokerage"]),
});

export const overrideProcedures = {
  retirementSalaryOverrides: createTRPCRouter({
    /**
     * Every salary change by year (a person's salary for a projection year), by year.
     */
    list: protectedProcedure.query(({ ctx }) =>
      ctx.db
        .select()
        .from(schema.retirementSalaryOverrides)
        .orderBy(asc(schema.retirementSalaryOverrides.projectionYear)),
    ),
    create: adminProcedure
      .input(
        z
          .object({
            personId: zId,
            projectionYear: zYear,
            overrideSalary: zDecimal,
            contributionProfileId: zId.nullable().optional(),
            salaryProfileId: zId.nullable().optional(),
            notes: z.string().nullable().optional(),
          })
          .superRefine(salaryBounds),
      )
      .mutation(async ({ ctx, input }) => {
        await personForSave(ctx.db, { sent: input.personId }, savedSalary);
        return ctx.db
          .insert(schema.retirementSalaryOverrides)
          .values({ ...input, createdBy: getSessionUserLabel(ctx.session) })
          .returning()
          .then(firstRow);
      }),
    update: adminProcedure
      .input(
        z
          .object({
            id: zId,
            personId: zId,
            projectionYear: zYear,
            overrideSalary: zDecimal,
            contributionProfileId: zId.nullable().optional(),
            salaryProfileId: zId.nullable().optional(),
            notes: z.string().nullable().optional(),
          })
          .superRefine(salaryBounds),
      )
      .mutation(async ({ ctx, input: { id, ...data } }) => {
        await personForUpdate(
          ctx.db,
          schema.retirementSalaryOverrides,
          id,
          data.personId,
          savedSalary,
        );
        return ctx.db
          .update(schema.retirementSalaryOverrides)
          .set({ ...data, updatedBy: getSessionUserLabel(ctx.session) })
          .where(eq(schema.retirementSalaryOverrides.id, id))
          .returning()
          .then(firstRow);
      }),
    delete: adminProcedure
      .input(z.object({ id: zId }))
      .mutation(({ ctx, input }) =>
        ctx.db
          .delete(schema.retirementSalaryOverrides)
          .where(eq(schema.retirementSalaryOverrides.id, input.id)),
      ),
  }),

  retirementBudgetOverrides: createTRPCRouter({
    /**
     * Every Retirement Profile's Retirement budget changes (a monthly amount
     * for a projection year), by profile, then year.
     */
    list: protectedProcedure.query(({ ctx }) =>
      ctx.db
        .select()
        .from(schema.retirementBudgetChanges)
        .orderBy(
          asc(schema.retirementBudgetChanges.profileId),
          asc(schema.retirementBudgetChanges.projectionYear),
        ),
    ),
    create: adminProcedure
      .input(
        z
          .object({
            profileId: zId,
            projectionYear: zYear,
            overrideMonthlyBudget: zDecimal,
            notes: z.string().nullable().optional(),
          })
          .superRefine(budgetBounds),
      )
      .mutation(({ ctx, input }) =>
        ctx.db
          .insert(schema.retirementBudgetChanges)
          .values({ ...input, createdBy: getSessionUserLabel(ctx.session) })
          .returning()
          .then(firstRow),
      ),
    update: adminProcedure
      .input(
        z
          .object({
            id: zId,
            projectionYear: zYear,
            overrideMonthlyBudget: zDecimal,
            notes: z.string().nullable().optional(),
          })
          .superRefine(budgetBounds),
      )
      .mutation(({ ctx, input: { id, ...data } }) =>
        ctx.db
          .update(schema.retirementBudgetChanges)
          .set({ ...data, updatedBy: getSessionUserLabel(ctx.session) })
          .where(eq(schema.retirementBudgetChanges.id, id))
          .returning()
          .then(firstRow),
      ),
    delete: adminProcedure
      .input(z.object({ id: zId }))
      .mutation(({ ctx, input }) =>
        ctx.db
          .delete(schema.retirementBudgetChanges)
          .where(eq(schema.retirementBudgetChanges.id, input.id)),
      ),
  }),

  projectionOverrides: createTRPCRouter({
    /**
     * One kind's saved changes by year (accumulation, decumulation or brokerage); [] when none.
     * An account type this version doesn't know is left out (`editableSavedSet`).
     */
    get: protectedProcedure
      .input(savedSetKindInput)
      .query(
        async ({ ctx, input }) =>
          editableSavedSet(
            input.overrideType,
            await storedSet(ctx.db, input.overrideType),
          ).rows,
      ),
    /**
     * What `get` leaves out of one kind's saved set: a note per account type this version
     * doesn't know (with each lump sum's or planned event's amount).
     */
    listUnknownTypeNotes: protectedProcedure
      .input(savedSetKindInput)
      .query(
        async ({ ctx, input }) =>
          editableSavedSet(
            input.overrideType,
            await storedSet(ctx.db, input.overrideType),
          ).unknownTypeNotes,
      ),
    /**
     * Replace one kind's saved changes by year, at the brokerage permission for every kind;
     * a set its kind's shape refuses is refused. Stored entries for unknown account types are
     * kept (`storeSet`); the notes name any a deleted row took.
     */
    save: brokerageProcedure
      .input(
        z
          .object({
            overrideType: z.enum(["accumulation", "decumulation", "brokerage"]),
            overrides: z.array(z.record(z.string(), z.unknown())),
          })
          .superRefine(({ overrideType, overrides }, check) => {
            const refused = savedSetShape(overrideType).safeParse(overrides);
            for (const issue of refused.error?.issues ?? [])
              check.addIssue({
                code: "custom",
                path: ["overrides", ...issue.path],
                message: issue.message,
              });
          }),
      )
      .mutation(async ({ ctx, input }) => {
        const { row, unknownTypeNotes } = await storeSet(
          ctx.db,
          getSessionUserLabel(ctx.session),
          input.overrideType,
          input.overrides,
        );
        return { ...row, unknownTypeNotes };
      }),
    /**
     * Delete one kind's saved changes by year, at the brokerage permission for every kind; the
     * Brokerage page's events to an account type this version doesn't know stay (`storeSet`).
     */
    clear: brokerageProcedure
      .input(
        z.object({
          overrideType: z.enum(["accumulation", "decumulation", "brokerage"]),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const { unknownTypeNotes } = await storeSet(
          ctx.db,
          getSessionUserLabel(ctx.session),
          input.overrideType,
          [],
          true,
        );
        return { unknownTypeNotes };
      }),
  }),
};
